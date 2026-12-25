const config = require('../config/groq');

async function complete(system, user, maxTokens = 1024, settings = config) {
    if (!process.env.GROQ_API_KEY) throw new Error('Groq key missing');
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
            Authorization: 'Bearer ' + process.env.GROQ_API_KEY,
            'Content-Type': 'application/json'
        },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
            ...settings,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
            temperature: 0.3,
            max_tokens: maxTokens
        })
    });
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        const error = new Error('Groq request failed (HTTP ' + response.status + ')');
        error.statusCode = response.status;
        error.code = data?.error?.code;
        throw error;
    }
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty Groq response');
    return content;
}

async function runAgent(agent, message, context = '', prefix = 'User Query: ') {
    const result = await complete(agent.systemPrompt, context ? context + '\n\n' + prefix + message : message);
    const json = result.match(/\{[\s\S]*\}/)?.[0];
    if (!json) throw new Error('Missing JSON in Groq response');
    return JSON.parse(json);
}

module.exports = { complete, runAgent };
