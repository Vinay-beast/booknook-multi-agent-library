const trace = require('./log');
const { SearchClient, SearchIndexClient, AzureKeyCredential } = require('@azure/search-documents');
const { DocumentAnalysisClient } = require('@azure/ai-form-recognizer');
const pool = require('../config/database');

class BookIndexingAgent {
    static configured() {
        const env = process.env;
        return Boolean(env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT && env.AZURE_DOCUMENT_INTELLIGENCE_KEY &&
            env.AZURE_SEARCH_ENDPOINT && env.AZURE_SEARCH_KEY);
    }

    constructor() {
        // Azure Document Intelligence (OCR)
        this.documentClient = new DocumentAnalysisClient(
            process.env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT,
            new AzureKeyCredential(process.env.AZURE_DOCUMENT_INTELLIGENCE_KEY)
        );

        // Azure Cognitive Search
        const endpoint = process.env.AZURE_SEARCH_ENDPOINT;
        const credential = new AzureKeyCredential(process.env.AZURE_SEARCH_KEY);
        this.indexName = 'book-pages-index';
        this.searchIndexClient = new SearchIndexClient(endpoint, credential);
        this.searchClient = new SearchClient(endpoint, this.indexName, credential);

        trace('📚 Book Indexing Agent initialized');
    }

    async extractTextFromPDF(pdfUrl, bookName, cloudOnly = false) {
        trace(`\n🖼️ OCR AGENT: Extracting text from "${bookName}"...`);

        try {
            // Text PDFs can be indexed even when cloud OCR is unavailable.
            if (!cloudOnly) try {
                const response = await fetch(pdfUrl, { signal: AbortSignal.timeout(20000) });
                if (response.ok) {
                    const pages = await require('./catalogIndex').extractPages(await response.arrayBuffer());
                    if (pages.length) return pages;
                }
            } catch { /* Fall through to OCR for image-only or unsupported content. */ }
            // Start the analysis
            trace(`   ⏳ Starting Document Intelligence analysis...`);
            const abortSignal = AbortSignal.timeout(300000);
            const poller = await this.documentClient.beginAnalyzeDocumentFromUrl(
                'prebuilt-read',
                pdfUrl, { abortSignal }
            );

            trace(`   ⏳ Waiting for OCR to complete (this may take a few minutes for large PDFs)...`);
            // Wait for completion
            const result = await poller.pollUntilDone({ abortSignal });

            trace(`   📄 Analysis complete. Found ${result.pages?.length || 0} pages.`);

            const pages = [];
            let pageNumber = 1;

            for (const page of result.pages || []) {
                let pageText = '';

                // Extract text from lines
                for (const line of page.lines || []) {
                    pageText += line.content + '\n';
                }

                if (pageText.trim()) {
                    pages.push({
                        pageNumber,
                        text: pageText.trim(),
                        wordCount: pageText.split(/\s+/).length
                    });
                }
                pageNumber++;
            }

            trace(`   ✅ Extracted ${pages.length} pages with text from "${bookName}"`);
            return pages;

        } catch (error) {
            console.error(`   ❌ OCR Error for "${bookName}":`);
            console.error(`      Error Type: ${error.name}`);
            console.error(`      Error Message: ${error.message}`);
            console.error(`      Error Code: ${error.code || 'N/A'}`);
            if (error.details) {
                console.error(`      Details: ${JSON.stringify(error.details)}`);
            }
            return [];
        }
    }

    // ========================================
    // AGENT 3: CHUNK AGENT - Splits text into chunks
    // ========================================
    chunkText(pages, bookName, chunkSize = 400) {
        trace(`\n📦 CHUNK AGENT: Splitting "${bookName}" into searchable chunks...`);

        const chunks = [];
        let chunkId = 1;

        for (const page of pages) {
            const words = page.text.split(/\s+/);

            // Create chunks of ~400 words with overlap
            for (let i = 0; i < words.length; i += chunkSize - 50) {
                const chunkWords = words.slice(i, i + chunkSize);
                const chunkText = chunkWords.join(' ');

                if (chunkText.length > 50) { // Skip very small chunks
                    chunks.push({
                        id: `${this.sanitizeId(bookName)}-p${page.pageNumber}-c${chunkId}`,
                        bookName: bookName,
                        pageNumber: page.pageNumber,
                        chunkIndex: chunkId,
                        content: chunkText,
                        wordCount: chunkWords.length,
                        // Extract some keywords (first 10 unique words > 4 chars)
                        keywords: [...new Set(
                            chunkWords
                                .filter(w => w.length > 4)
                                .map(w => w.toLowerCase().replace(/[^a-z]/g, ''))
                                .filter(w => w.length > 4)
                        )].slice(0, 20).join(', ')
                    });
                    chunkId++;
                }
            }
        }

        trace(`   ✅ Created ${chunks.length} chunks from "${bookName}"`);
        return chunks;
    }

    // Helper to sanitize IDs for Azure Search
    sanitizeId(str) {
        return str
            .replace(/[^a-zA-Z0-9-_]/g, '-')
            .replace(/-+/g, '-')
            .substring(0, 50);
    }

    async createSearchIndex(replace = true) {
        trace('\n🗂️ INDEX AGENT: Creating Azure Cognitive Search index...');

        const indexSchema = {
            name: this.indexName,
            fields: [
                { name: 'id', type: 'Edm.String', key: true, searchable: false },
                { name: 'bookName', type: 'Edm.String', searchable: true, filterable: true, facetable: true },
                { name: 'pageNumber', type: 'Edm.Int32', filterable: true, sortable: true },
                { name: 'chunkIndex', type: 'Edm.Int32', filterable: true },
                { name: 'content', type: 'Edm.String', searchable: true, analyzer: 'en.microsoft' },
                { name: 'wordCount', type: 'Edm.Int32', filterable: true },
                { name: 'keywords', type: 'Edm.String', searchable: true }
            ]
        };

        try {
            // Never remove the index during a single PDF upload.
            try {
                if (replace) await this.searchIndexClient.deleteIndex(this.indexName);
            } catch (e) {
                if (e.statusCode !== 404) throw e;
            }

            // Create new index
            await this.searchIndexClient.createIndex(indexSchema);
            trace('   ✅ Search index created successfully');
            return true;

        } catch (error) {
            console.error('   ❌ Error creating index:', error.message);
            return false;
        }
    }

    // ========================================
    // AGENT 4 (continued): Push chunks to index
    // ========================================
    async pushToSearchIndex(chunks) {
        trace(`\n📤 INDEX AGENT: Pushing ${chunks.length} chunks to Azure Search...`);

        try {
            // Upload in batches of 100
            const batchSize = 100;
            for (let i = 0; i < chunks.length; i += batchSize) {
                const batch = chunks.slice(i, i + batchSize);
                const { results } = await this.searchClient.uploadDocuments(batch);
                if (results.length !== batch.length || results.some(item => !item.succeeded)) {
                    throw new Error('Azure rejected one or more index documents');
                }
                trace(`   📦 Uploaded batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(chunks.length / batchSize)}`);
            }

            trace(`   ✅ Successfully indexed ${chunks.length} chunks`);
            return true;

        } catch (error) {
            console.error('   ❌ Error pushing to index:', error.message);
            return false;
        }
    }

    // ========================================
    // MAIN: Run full indexing pipeline
    // ========================================
    runIndexingPipeline() {
        if (!this.activeRun) {
            this.activeRun = this.rebuild().finally(() => { this.activeRun = null; });
        }
        return this.activeRun;
    }

    async rebuild() {
        trace('\n' + '═'.repeat(60));
        trace('🚀 BOOK INDEXING PIPELINE STARTED');
        trace('═'.repeat(60));

        const startTime = Date.now();
        const results = {
            success: false,
            booksProcessed: 0,
            chunksCreated: 0,
            errors: []
        };

        try {
            // Keep the working index intact until storage and OCR have succeeded.
            const [catalog] = await pool.query("SELECT title, author, content_url FROM books WHERE content_type='pdf' AND content_url IS NOT NULL");
            const pdfs = catalog.map(book => ({ name: book.title + ' by ' + book.author, url: book.content_url }));
            if (pdfs.length === 0) {
                trace('No PDFs found in the catalog');
                results.success = true;
                results.message = 'No PDFs found to index';
                return results;
            }

            const allChunks = [];

            for (const pdf of pdfs) {
                const bookName = pdf.name;
                const pages = await this.extractTextFromPDF(pdf.url, bookName);

                if (pages.length > 0) {
                    // Create chunks
                    const chunks = this.chunkText(pages, bookName);
                    if (!chunks.length) {
                        results.errors.push('No indexable chunks for ' + bookName);
                        continue;
                    }
                    allChunks.push(...chunks);
                    results.booksProcessed++;
                } else {
                    results.errors.push(`No text extracted from ${bookName}`);
                }
            }

            if (results.errors.length || !allChunks.length) {
                throw new Error('Incomplete extraction. Existing search index retained.');
            }
            if (!await this.createSearchIndex()) throw new Error('Failed to create search index');
            if (!await this.pushToSearchIndex(allChunks)) throw new Error('Index upload failed');
            results.chunksCreated = allChunks.length;
            results.success = true;

        } catch (error) {
            console.error('❌ Pipeline Error:', error);
            results.errors.push(error.message);
        }

        const endTime = Date.now();

        trace('\n' + '═'.repeat(60));
        trace('✅ INDEXING PIPELINE COMPLETE');
        trace(`   ⏱️ Total time: ${Math.round((endTime - startTime) / 1000)}s`);
        trace(`   📚 Books processed: ${results.booksProcessed}`);
        trace(`   📦 Chunks created: ${results.chunksCreated}`);
        if (results.errors.length > 0) {
            trace(`   ⚠️ Errors: ${results.errors.length}`);
        }
        trace('═'.repeat(60) + '\n');

        return results;
    }

    // ========================================
    // INDEX SINGLE BOOK (for new uploads)
    // ========================================
    async indexSingleBook(pdfUrl, bookName) {
        trace(`\n📖 Indexing single book: ${bookName}`);

        try {
            // Extract text
            const pages = await this.extractTextFromPDF(pdfUrl, bookName);

            if (pages.length === 0) {
                return { success: false, error: 'No text extracted from PDF' };
            }

            // Create chunks
            const chunks = this.chunkText(pages, bookName);

            // Push to index
            if (!chunks.length || !await this.pushToSearchIndex(chunks)) {
                return { success: false, error: 'No chunks indexed or upload failed' };
            }

            return {
                success: true,
                pagesProcessed: pages.length,
                chunksCreated: chunks.length
            };

        } catch (error) {
            console.error('Error indexing book:', error);
            return { success: false, error: error.message };
        }
    }

    // ========================================
    // GET INDEX STATS
    // ========================================
    async getIndexStats() {
        try {
            const index = await this.searchIndexClient.getIndex(this.indexName);

            // Get document count
            const countResult = await this.searchClient.search('*', {
                top: 0,
                includeTotalCount: true
            });

            return {
                indexName: this.indexName,
                documentCount: countResult.count || 0,
                fields: index.fields.map(f => f.name)
            };

        } catch (error) {
            return {
                indexName: this.indexName,
                error: error.message
            };
        }
    }
}

module.exports = BookIndexingAgent;
