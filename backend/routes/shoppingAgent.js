const { unitPrice, fees, COD_FEE, shippingOptions } = require('../pricing.mjs');
const trace = require('../services/log');
// ============================================
// SHOPPING AGENT API - AI Shopping Assistant
// Uses Groq AI to understand user intent
// Automatically processes buy/rent/gift orders
// ============================================

const router = require('express').Router();
const groq = require('../services/groqClient');
const pool = require('../config/database');
const auth = require('../middleware/auth');

// Groq API Config (using same as bookSearch)

// ============================================
// GROQ API HELPER
// ============================================

async function callGroqAI(systemPrompt, userMessage) {
    return groq.complete(systemPrompt, userMessage, 768);
}

// ============================================
// INTENT EXTRACTION AGENT
// ============================================

const INTENT_SYSTEM_PROMPT = `You are a Shopping Intent Analyzer. Extract user's shopping intent from their message.

Identify:
1. action: "buy" | "rent" | "gift" | "unknown"
2. book_query: The book name/title they want (clean it up, e.g., "clean code book" -> "Clean Code")
3. rental_days: Number of days for rental (ONLY 30 or 60 allowed, default 30, extract from "for X days/weeks/months")
4. delivery_speed: For buy action only - "standard" | "express" | "priority" (extract from "fast/quick delivery" = express, "urgent/same day" = priority, default = standard)
5. payment_method: For buy action only - "cod" | "online" (extract from "cod/cash on delivery/pay on delivery" = cod, otherwise = online). IMPORTANT: COD is ONLY for buy action, rent and gift are always online.
6. gift_email: Email address if gifting (extract email format)
7. confidence: 0-100 how confident you are

IMPORTANT FOR RENTAL: Only 30 or 60 days allowed. If user says "45 days" or "2 weeks" -> default to 30. If "2 months" or "90 days" -> use 60.
IMPORTANT FOR PAYMENT: COD is only available for buy action. Rent and gift are always online payment.

Examples:
- "buy clean code book" -> action: buy, book_query: "Clean Code", delivery_speed: "standard", payment_method: "online"
- "buy atomic habits with cod" -> action: buy, book_query: "Atomic Habits", payment_method: "cod"
- "buy with cash on delivery" -> action: buy, payment_method: "cod"
- "buy atomic habits with fast delivery" -> action: buy, book_query: "Atomic Habits", delivery_speed: "express", payment_method: "online"
- "rent atomic habits for 30 days" -> action: rent, book_query: "Atomic Habits", rental_days: 30, payment_method: "online"
- "rent for 2 months" -> rental_days: 60, payment_method: "online"
- "gift sapiens to user@example.com" -> action: gift, book_query: "Sapiens", gift_email: "user@example.com", payment_method: "online"

RESPOND ONLY WITH VALID JSON:
{
    "action": "buy|rent|gift|unknown",
    "book_query": "Book Name",
    "rental_days": 30,
    "delivery_speed": "standard|express|priority",
    "payment_method": "cod|online",
    "gift_email": "email@example.com or null",
    "confidence": 85
}`;

// ============================================
// BOOK MATCHING (AI-Powered Semantic Search)
// ============================================

async function findBookByQuery(bookQuery) {
    // Step 1: Try exact match first (fast path)
    const [exactMatch] = await pool.query(
        'SELECT id,title,author,price,stock,image_url FROM books WHERE LOWER(title) = LOWER(?) OR LOWER(author) = LOWER(?) LIMIT 1',
        [bookQuery, bookQuery]
    );

    if (exactMatch.length > 0) {
        trace('✓ Exact match found');
        return exactMatch[0];
    }

    // Step 2: Get candidate books using word-based SQL filter
    // Extract meaningful words (remove short words and common stop words)
    const stopWords = ['and', 'the', 'for', 'with', 'or', 'a', 'an', 'of', 'in', 'to'];
    const words = bookQuery.toLowerCase()
        .split(/\s+/)
        .filter(w => w.length > 2 && !stopWords.includes(w));

    if (words.length === 0) {
        trace('✗ No meaningful words in query');
        return null;
    }

    trace('📝 Search words extracted:', words);

    // Build OR conditions for each word
    const conditions = words.map(() =>
        '(LOWER(title) LIKE ? OR LOWER(author) LIKE ?)'
    ).join(' OR ');

    const params = words.flatMap(word => [`%${word}%`, `%${word}%`]);

    const [candidates] = await pool.query(
        `SELECT id, title, author, price, stock, image_url FROM books 
         WHERE ${conditions}
         LIMIT 50`,
        params
    );

    trace(`📚 Found ${candidates.length} candidate books`);

    if (candidates.length === 0) {
        return null;
    }

    // If only one candidate, return it directly
    if (candidates.length === 1) {
        trace('✓ Single candidate found');
        return candidates[0];
    }

    // Step 3: Use AI to find best semantic match from candidates
    const bookList = candidates.map((b, idx) =>
        `${idx + 1}. ID=${b.id}: "${b.title}" by ${b.author}`
    ).join('\n');

    const matchPrompt = `You are a book matching expert. The user is searching for a book.

User's search query: "${bookQuery}"

Candidate books from our catalog:
${bookList}

Find the book that BEST matches the user's query. Consider:
- Semantic similarity (meaning, not just exact words)
- Handle typos, extra words, missing words, word order
- "rich dad and poor dad" should match "Rich Dad Poor Dad"
- "harry potter first book" should match "Harry Potter and the Philosopher's Stone"
- "atomic habit" should match "Atomic Habits"

RESPOND ONLY WITH VALID JSON:
{
    "book_id": "<exact ID string from the list>",
    "confidence": <0-100>,
    "matched_title": "<book title>"
}

If no good match exists, use: {"book_id": null, "confidence": 0, "matched_title": null}`;

    try {
        trace('🤖 Asking AI to find best match...');
        const aiResponse = await callGroqAI(matchPrompt, `Find the best matching book for: "${bookQuery}"`);

        // Parse AI response
        const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
        const result = JSON.parse(jsonMatch ? jsonMatch[0] : aiResponse);

        trace('🎯 AI Match Result:', result);

        // Require at least 50% confidence
        if (!result.book_id || result.confidence < 50) {
            trace('✗ Low confidence or no match');
            return null;
        }

        return candidates.find(b => String(b.id) === String(result.book_id)) ?? null;

    } catch (error) {
        console.error('⚠ AI matching failed:', error.message);
        // Fallback: return first candidate
        trace('↩ Falling back to first candidate');
        return candidates[0];
    }
}

// ============================================
// PREPARE ORDER DATA (NOT CREATED YET)
// ============================================

async function prepareOrderData(book, mode, rentalDays = null, giftEmail = null, deliverySpeed = 'standard', paymentMethod = 'online') {
    try {
        const bookId = book.id;
        const fullPrice = Number(book.price || 0);

        // Validate payment method for non-buy modes
        if ((mode === 'rent' || mode === 'gift') && paymentMethod === 'cod') {
            paymentMethod = 'online'; // Force online for rent/gift
            trace('⚠ COD not available for rent/gift, using online payment');
        }

        // Validate rental days (only 30 or 60 allowed)
        let rentalDuration = null;
        if (mode === 'rent') {
            rentalDuration = rentalDays || 30;
            if (rentalDuration !== 30 && rentalDuration !== 60) {
                // Round to nearest valid option
                rentalDuration = rentalDuration <= 45 ? 30 : 60;
            }
        }

        // Calculate price based on mode
        const finalPrice = unitPrice(fullPrice, mode, rentalDuration);

        // Check stock for buy mode (but DON'T reduce it yet - will reduce on payment success)
        if (mode === 'buy') {
            if (Number(book.stock) < 1) {
                throw new Error('Book out of stock');
            }
        }

        // Calculate shipping fee and ETA based on delivery speed
        const { shippingFee, codFee, etaDays } = fees(mode, deliverySpeed, paymentMethod);
        const total = finalPrice + shippingFee + codFee;

        // Return prepared order data (NOT created in DB yet)
        // Order will be created when user proceeds to payment
        return {
            book: {
                id: book.id,
                title: book.title,
                author: book.author,
                image_url: book.image_url,
                price: fullPrice,
                stock: book.stock
            },
            orderData: {
                items: [{ book_id: bookId, quantity: 1 }],
                mode,
                payment_method: paymentMethod === 'cod' ? 'cod' : 'razorpay',
                rental_duration: rentalDuration,
                gift_email: giftEmail,
                shipping_speed: mode === 'buy' ? (deliverySpeed || 'standard') : null,
                notes: 'Created via AI Shopping Agent'
            },
            pricing: {
                bookPrice: fullPrice,
                finalPrice: Number(finalPrice.toFixed(2)),
                shippingFee: shippingFee,
                codFee: codFee,
                total: Number(total.toFixed(2)),
                rentalDays: rentalDuration,
                deliverySpeed: mode === 'buy' ? (deliverySpeed || 'standard') : null,
                etaDays: mode === 'buy' ? etaDays : null
            },
            paymentMethod: paymentMethod,
            giftEmail: giftEmail
        };

    } catch (error) {
        throw error;
    }
}

// ============================================
// MAIN SHOPPING AGENT ENDPOINT
// ============================================

/**
 * POST /api/shopping-agent/process
 * Process natural language shopping query
 * 
 * Body: { query: "buy clean code book" }
 * Returns: Order details and payment info
 */
router.post('/process', auth, async (req, res) => {
    try {
        const { query } = req.body;

        if (!query || typeof query !== 'string' || query.trim().length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a shopping query'
            });
        }

        trace('\n🛒 Shopping Agent Processing:', query);
        trace('User ID:', req.user.id);

        // STEP 1: Extract intent using AI
        trace('\n📊 Step 1: Analyzing intent...');
        let intent;
        let source = 'Groq';
        try {
            const response = await callGroqAI(INTENT_SYSTEM_PROMPT, query);
            intent = JSON.parse(response.match(/\{[\s\S]*\}/)?.[0] || response);
        } catch {
            source = 'catalog rules';
            const command = query.trim().match(/^(?:please\s+)?(buy|rent|gift)\s+(.+)$/i);
            if (!command) return res.status(400).json({ message: 'Try "buy Dune" or "rent Dune for 30 days".' });
            const email = command[2].match(/\bto\s+(\S+@\S+\.\S+)$/i);
            const rental = command[2].match(/\bfor\s+(30|60)\s+days?$/i);
            intent = {
                action: command[1].toLowerCase(), confidence: 100, gift_email: email?.[1],
                rental_days: Number(rental?.[1] || 30),
                payment_method: /\b(cod|cash on delivery)$/i.test(query) ? 'cod' : 'online',
                book_query: command[2].replace(/\s+(?:to\s+\S+@\S+|for\s+(?:30|60)\s+days?|(?:with\s+)?(?:cod|cash on delivery))$/i, '').trim()
            };
        }

        trace('Intent extracted:', intent);

        // Validate intent
        if (!intent.action || intent.action === 'unknown' || intent.confidence < 50) {
            return res.status(400).json({
                success: false,
                message: 'Could not understand your request. Please specify if you want to buy, rent, or gift a book.',
                suggestion: 'Try: "buy [book name]", "rent [book name] for [X] days", or "gift [book name] to [email]"'
            });
        }

        if (!intent.book_query || intent.book_query.trim().length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Please specify which book you want to ' + intent.action
            });
        }

        // Validate gift email if action is gift
        if (intent.action === 'gift' && !intent.gift_email) {
            return res.status(400).json({
                success: false,
                message: 'Please provide recipient email for gifting',
                suggestion: 'Try: "gift [book name] to recipient@example.com"'
            });
        }

        // STEP 2: Find the book
        trace('\n📚 Step 2: Searching for book:', intent.book_query);
        const book = await findBookByQuery(intent.book_query);

        if (!book) {
            return res.status(404).json({
                success: false,
                message: `Sorry, we couldn't find "${intent.book_query}" in our catalog.`,
                suggestion: 'Try browsing our catalog or searching with a different title'
            });
        }

        trace('Book found:', book.title, 'by', book.author);

        // Check stock for buy mode
        if (intent.action === 'buy' && book.stock < 1) {
            return res.status(400).json({
                success: false,
                message: `"${book.title}" is currently out of stock. Would you like to rent it instead?`,
                book: {
                    id: book.id,
                    title: book.title,
                    author: book.author,
                    price: book.price
                }
            });
        }

        // Validate rental duration
        if (intent.action === 'rent') {
            let days = intent.rental_days || 30;
            if (days !== 30 && days !== 60) {
                days = days <= 45 ? 30 : 60;
                trace(`Rental days adjusted from ${intent.rental_days} to ${days} (only 30/60 allowed)`);
                intent.rental_days = days;
            }
        }

        // Validate and normalize payment method
        let paymentMethod = 'online'; // default
        if (intent.action === 'buy' && intent.payment_method === 'cod') {
            paymentMethod = 'cod';
        } else if (intent.payment_method === 'cod' && (intent.action === 'rent' || intent.action === 'gift')) {
            return res.status(400).json({
                success: false,
                message: `COD is only available for buying books. ${intent.action === 'rent' ? 'Rentals' : 'Gifts'} require online payment.`,
                suggestion: `Try: "${intent.action} ${intent.book_query}" (online payment only)`
            });
        }

        // STEP 3: Prepare order data (NOT creating order yet)
        trace('\n💳 Step 3: Preparing order data...');
        const preparedOrder = await prepareOrderData(
            book,
            intent.action,
            intent.rental_days,
            intent.gift_email,
            intent.delivery_speed,
            paymentMethod
        );

        trace('Order prepared (not created yet)');

        // STEP 4: Generate friendly response
        let message = '';
        let deliveryInfo = '';
        let paymentInfo = '';

        if (intent.action === 'buy') {
            const speedNames = { standard: 'Standard', express: 'Express', priority: 'Priority' };
            const speedName = speedNames[preparedOrder.pricing.deliverySpeed] || 'Standard';
            deliveryInfo = `${speedName} delivery (₹${preparedOrder.pricing.shippingFee}, ${preparedOrder.pricing.etaDays} days)`;

            if (paymentMethod === 'cod') {
                paymentInfo = `Cash on Delivery (₹${preparedOrder.pricing.codFee} COD fee)`;
                message = `Great! "${book.title}" by ${book.author} is ready for purchase with ${speedName} delivery and COD payment.`;
            } else {
                paymentInfo = 'Online Payment (Razorpay)';
                message = `Great! "${book.title}" by ${book.author} is ready for purchase with ${speedName} delivery.`;
            }
        } else if (intent.action === 'rent') {
            paymentInfo = 'Online Payment (Razorpay)';
            message = `Perfect! "${book.title}" by ${book.author} is ready as a ${preparedOrder.pricing.rentalDays}-day rental.`;
        } else if (intent.action === 'gift') {
            paymentInfo = 'Online Payment (Razorpay)';
            message = `Wonderful! "${book.title}" by ${book.author} will be gifted to ${intent.gift_email}.`;
        }

        // Determine if online payment is needed or COD
        const needsOnlinePayment = paymentMethod !== 'cod';
        const instructions = paymentMethod === 'cod'
            ? 'Click "Place Order" to confirm your COD order'
            : 'Click "Proceed to Payment" to create order and complete purchase';

        // Return success with prepared order data (order NOT created yet)
        return res.json({
            success: true,
            message,
            source,
            deliveryInfo,
            paymentInfo,
            action: intent.action,
            book: preparedOrder.book,
            orderData: preparedOrder.orderData, // Data to create order
            pricing: preparedOrder.pricing,
            paymentMethod: paymentMethod,
            needsPayment: needsOnlinePayment,
            instructions: instructions
        });

    } catch (error) {
        console.error('Shopping agent error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to process your request',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
});

// ============================================
// QUICK SUGGESTIONS ENDPOINT
// ============================================

/**
 * GET /api/shopping-agent/suggestions
 * Get example queries for users
 */
router.get('/suggestions', (req, res) => {
    res.json({
        suggestions: [
            "buy Clean Code book",
            "buy Atomic Habits with cod",
            "buy with cash on delivery",
            "buy Atomic Habits with express delivery",
            "rent Atomic Habits for 30 days",
            "rent for 60 days",
            "gift Sapiens to friend@example.com",
            "I want to buy The Pragmatic Programmer with priority delivery"
        ],
        examples: {
            buy: "buy [book name] with [standard/express/priority] delivery",
            buy_cod: "buy [book name] with cod",
            rent: "rent [book name] for [30 or 60] days",
            gift: "gift [book name] to [email]"
        },
        deliveryOptions: shippingOptions.map(({ value, fee, days, label }) => ({
                speed: value, fee, days, label: `${label} - ₹${fee}`
            })),
        paymentOptions: [
            { method: 'online', label: 'Online Payment (Razorpay)', fee: 0, available: ['buy', 'rent', 'gift'] },
            { method: 'cod', label: 'Cash on Delivery', fee: COD_FEE, available: ['buy'] }
        ],
        rentalOptions: [
            { days: 30, label: '30 days' },
            { days: 60, label: '60 days (2 months)' }
        ]
    });
});

module.exports = router;
