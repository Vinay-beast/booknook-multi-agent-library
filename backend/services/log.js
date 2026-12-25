// Agent traces can include query text and order details. Opt in locally only.
module.exports = process.env.NODE_ENV !== 'production' && process.env.DEBUG_AGENTS === 'true'
    ? console.log.bind(console)
    : () => {};
