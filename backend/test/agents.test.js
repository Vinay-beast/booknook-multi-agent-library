const { test } = require('node:test');
const assert = require('node:assert/strict');
const groq = require('../services/groqClient');
const Indexer = require('../services/bookIndexingAgent');
const pool = require('../config/database');
const search = require('../services/pageSearch');
const { DocumentAnalysisClient } = require('@azure/ai-form-recognizer');
process.env.AZURE_DOCUMENT_INTELLIGENCE_KEY = 'fixture';
process.env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT = 'https://example.invalid';
const book = { id: 7, title: 'Dune', author: 'Frank Herbert', price: 300, stock: 5, category: 'fiction' };

async function invoke(t, route, path, input) {
    const router = require('../routes/' + route);
    const handler = router.stack.find(r => r.route?.path === path).route.stack.at(-1).handle;
    const req = { body: input, user: { id: 1 }, file: { buffer: Buffer.alloc(1), size: 1 } };
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    t.mock.method(pool, 'query', async sql => {
        assert.match(sql.trim(), /^SELECT/i);
        return [[{ ...book }]];
    });
    await handler(req, res);
    assert.equal(res.body?.success, true, JSON.stringify(res.body));
    return res.body;
}

test('recommendation pipeline ranks the fixture book without falling back', async t => {
    const answers = {
        INTENT: { genre: 'fiction', keywords: ['dune'], book_count: 1 },
        HISTORY: {}, MOOD: {}, SEARCH: {}, RANKING: { ranked_books: [{ book_id: 7, final_score: 99 }] },
        COORDINATOR: { message: 'Try Dune' }
    };
    const replies = ['INTENT', 'MOOD', 'HISTORY', 'SEARCH', 'RANKING', 'COORDINATOR'].map(name => answers[name]);
    t.mock.method(groq, 'runAgent', async agent => {
        assert.ok(agent.systemPrompt);
        return replies.shift();
    });
    const response = await invoke(t, 'recommendations', '/chat', { message: 'Recommend fiction' });
    assert.equal(response.message, 'Try Dune');
    assert.equal(response.recommendations[0].id, 7);
});

test('shopping assistant prepares a purchase without placing an order', async t => {
    t.mock.method(groq, 'complete', async () => JSON.stringify({
        action: 'buy', book_query: 'Dune', confidence: 100, payment_method: 'cod'
    }));
    const result = await invoke(t, 'shoppingAgent', '/process', { query: 'Buy Dune' });
    assert.ok(result.orderData);
    assert.equal(result.paymentMethod, 'cod');
});

test('support runs classification, retrieval, resolution and composition', async t => {
    const mock = t.mock.method(groq, 'runAgent', async () => ({ category: 'order_status', message: 'Order found' }));
    const result = await invoke(t, 'resolutionAgent', '/process', { query: 'Can you investigate a delay in my order?' });
    assert.equal(mock.mock.callCount(), 3);
    assert.equal(result.message, 'Order found');
});

test('support looks up payment actions without asking another model to confirm payments', async t => {
    const model = t.mock.method(groq, 'runAgent', async () => ({ category: 'payment_issue' }));
    const result = await invoke(t, 'resolutionAgent', '/process', { query: 'Payment failed' });
    assert.equal(result.action, 'escalate');
    assert.equal(result.actionButtonText, 'Request payment review');
    assert.equal(model.mock.callCount(), 1);
});

test('image search goes from OCR to catalog match', async t => {
    t.mock.method(DocumentAnalysisClient.prototype, 'beginAnalyzeDocument', async () => ({
        pollUntilDone: async () => ({ pages: [{ lines: [{ content: 'Dune by Frank Herbert' }] }] })
    }));
    const stages = [];
    t.mock.method(search, 'azureMatch', async () => { stages.push('azure'); return null; });
    t.mock.method(search, 'postgresMatch', async () => { stages.push('postgres'); return null; });
    t.mock.method(groq, 'runAgent', async () => {
        stages.push('groq');
        return { book_title: 'Dune', author: book.author, confidence: 95 };
    });
    const result = await invoke(t, 'bookSearch', '/image', {});
    assert.equal(result.result.book.id, 7);
    assert.deepEqual(stages, ['azure', 'postgres', 'groq']);
});

test('simultaneous rebuilds share one run and failed OCR preserves the index', async t => {
    t.mock.method(console, 'error', () => {});
    const agent = Object.create(Indexer.prototype);
    t.mock.method(pool, 'query', async () => [[{ ...book, content_url: 'fixture' }]]);
    agent.getBookNameFromFilename = async () => 'Dune';
    agent.extractTextFromPDF = async () => [];
    let resets = 0;
    agent.createSearchIndex = async () => { resets++; };
    const first = agent.runIndexingPipeline();
    assert.equal(first, agent.runIndexingPipeline());
    assert.equal((await first).success, false);
    assert.equal(resets, 0);
});

test('successful indexing batches chunks and reports a rejected document', async t => {
    const agent = Object.create(Indexer.prototype);
    agent.extractTextFromPDF = async () => [{ pageNumber: 1, text: 'Chapter one. '.repeat(100) }];
    agent.searchClient = { uploadDocuments: async batch => ({ results: batch.map(() => ({ succeeded: true })) }) };
    const result = await agent.indexSingleBook('fixture', 'Dune');
    assert.equal(result.success, true);
    assert.equal(result.chunksCreated, 1);
    agent.searchClient.uploadDocuments = async () => ({ results: [{ succeeded: false }] });
    t.mock.method(console, 'error', () => {});
    assert.equal((await agent.indexSingleBook('fixture', 'Dune')).success, false);
});

test('summary reads a local PDF once, checks access again on cache hits', async t => {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    const generate = t.mock.fn(async () => ({ response: { text: () => 'Summary fixture' } }));
    t.mock.method(GoogleGenerativeAI.prototype, 'getGenerativeModel', () => ({ generateContent: generate }));
    const text = 'BT /F1 8 Tf 40 700 Td (' + 'A traveler reads a story. '.repeat(5) + ') Tj ET';
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        '<< /Length ' + text.length + ' >>\nstream\n' + text + '\nendstream',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
    ];
    let pdf = '%PDF-1.4\n';
    let xref = 'xref\n0 6\n0000000000 65535 f \n';
    objects.forEach((obj, i) => {
        xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
        pdf += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n';
    });
    pdf += xref + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF';
    const url = 'data:application/pdf;base64,' + Buffer.from(pdf).toString('base64');
    const router = require('../routes/summaries');
    const handler = router.stack.find(r => r.route?.path === '/generate').route.stack.at(-1).handle;
    let allowed = true;
    t.mock.method(pool, 'query', async () => [allowed ? [{ title: 'Fixture', content_url: url }] : []]);
    const req = { user: { id: 1 }, body: { bookId: 1, startPage: 1, endPage: 1 } };
    const res = { status(code) { this.code = code; return this; }, json(data) { this.body = data; } };
    await handler(req, res);
    assert.equal(res.body.summary, 'Summary fixture', JSON.stringify(res.body));
    await handler(req, res);
    assert.equal(generate.mock.callCount(), 1);
    req.body.refresh = true;
    await handler(req, res);
    assert.equal(generate.mock.callCount(), 2);
    req.body.refresh = false;
    t.mock.method(GoogleGenerativeAI.prototype, 'getGenerativeModel', () => { throw new Error('offline'); });
    t.mock.method(groq, 'runAgent', async () => ({ summary: 'Groq backup' }));
    req.body.refresh = true;
    await handler(req, res);
    assert.equal(res.body.summary, 'Groq backup');
    req.body.refresh = false;
    allowed = false;
    await handler(req, res);
    assert.equal(res.code, 403);
});

test('Azure index hit skips PostgreSQL search and Groq', async t => {
    t.mock.method(search, 'readPage', async () => ({ text: 'a sample passage', source: 'fixture' }));
    t.mock.method(search, 'azureMatch', async () => ({ book, page: 4 }));
    const postgres = t.mock.method(search, 'postgresMatch', async () => null);
    const groqCall = t.mock.method(groq, 'runAgent', async () => ({}));
    const { result } = await invoke(t, 'bookSearch', '/image', {});
    assert.equal(result.source, 'Azure AI Search');
    assert.equal(result.page, 4);
    assert.equal(postgres.mock.callCount() + groqCall.mock.callCount(), 0);
});

test('PostgreSQL can match a page during Azure outage without a Groq call', async t => {
    t.mock.method(search, 'readPage', async () => ({ text: 'a sample passage', source: 'Tesseract' }));
    t.mock.method(search, 'azureMatch', async () => { throw new Error('offline'); });
    t.mock.method(search, 'postgresMatch', async () => ({ book, page: 18 }));
    const groqCall = t.mock.method(groq, 'runAgent', async () => ({}));
    const { result } = await invoke(t, 'bookSearch', '/image', {});
    assert.equal(result.source, 'PostgreSQL');
    assert.equal(result.page, 18);
    assert.equal(groqCall.mock.callCount(), 0);
});

test('image without OCR text uses the vision fallback', async t => {
    t.mock.method(search, 'readPage', async () => ({ text: '', source: 'unavailable' }));
    t.mock.method(search, 'vision', async () => ({ book_title: 'Dune' }));
    const { result } = await invoke(t, 'bookSearch', '/image', {});
    assert.equal(result.source, 'Groq vision');
});

test('local shopping rules prepare a rental when Groq is unavailable', async t => {
    t.mock.method(groq, 'complete', async () => { throw new Error('offline'); });
    const result = await invoke(t, 'shoppingAgent', '/process', { query: 'rent Dune for 60 days' });
    assert.equal(result.source, 'catalog rules');
    assert.equal(result.orderData.rental_duration, 60);
});

test('local support fallback uses the requesting user order records', async t => {
    t.mock.method(groq, 'runAgent', async () => { throw new Error('offline'); });
    const result = await invoke(t, 'resolutionAgent', '/process', { query: 'Last order' });
    assert.equal(result.source, 'order records');
});
