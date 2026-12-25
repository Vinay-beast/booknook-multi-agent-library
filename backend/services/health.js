// Live checks use synthetic input and never change books, orders or indexes.
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { DocumentModelAdministrationClient, AzureKeyCredential } = require('@azure/ai-form-recognizer');
const { BlobServiceClient } = require('@azure/storage-blob');
const { SearchClient } = require('@azure/search-documents');
const { runAgent } = require('../services/groqClient');

async function check(name, test) {
    try {
        await test();
        return { name, ok: true };
    } catch (err) {
        const code = err.statusCode || err.status || err.cause?.code || err.name;
        if (err.errorDetails?.some(detail => detail.reason === 'API_KEY_INVALID')) {
            err.code = 'API_KEY_INVALID';
        }
        const reason = String(err.code || '').match(/^[a-zA-Z_]{1,40}$/)?.[0] || '';
        return { name, ok: false, detail: [code, reason].filter(Boolean).join(' ') };
    }
}

const env = process.env;
const opts = () => ({ abortSignal: AbortSignal.timeout(20000) });
function checkServices() {
    return Promise.all([
        check('Groq', async () => {
            const answer = await runAgent({ systemPrompt: 'Return JSON with key title containing the book title.' }, 'Find Dune');
            if (answer.title !== 'Dune') throw new Error();
        }),
        check('Gemini summary', async () => {
            const model = new GoogleGenerativeAI(env.GEMINI_API_KEY).getGenerativeModel({
                model: env.GEMINI_MODEL || 'gemini-2.5-flash'
            });
            const result = await model.generateContent('Summarize in three words: A bookstore opened today.', { timeout: 20000 });
            if (!result.response.text()) throw new Error();
        }),
        (env.AZURE_DOCUMENT_INTELLIGENCE_KEY || env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT) && check('Azure OCR', async () => {
            const client = new DocumentModelAdministrationClient(env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT,
                new AzureKeyCredential(env.AZURE_DOCUMENT_INTELLIGENCE_KEY));
            await client.getResourceDetails(opts());
        }),
        check('Azure book storage', async () => {
            const storage = BlobServiceClient.fromConnectionString(env.AZURE_STORAGE_CONNECTION_STRING);
            await storage.getContainerClient('book-content').getProperties(opts());
        }),
        (env.AZURE_SEARCH_KEY || env.AZURE_SEARCH_ENDPOINT) && check('Azure search index', async () => {
            const client = new SearchClient(env.AZURE_SEARCH_ENDPOINT, 'book-pages-index',
                new AzureKeyCredential(env.AZURE_SEARCH_KEY));
            await client.getDocumentsCount(opts());
        })
    ].filter(Boolean));
}

module.exports = { checkServices };
