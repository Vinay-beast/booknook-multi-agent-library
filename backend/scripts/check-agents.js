require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
require('../services/health').checkServices().then(results => {
    for (const { name, ok, detail } of results) console.log(name, ok ? 'OK' : 'FAILED ' + detail);
    process.exit(results.every(result => result.ok) ? 0 : 1);
});
