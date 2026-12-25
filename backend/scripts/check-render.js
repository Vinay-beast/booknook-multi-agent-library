// Render runs npm ci during builds. Do not spend AI quota on cold starts,
// health probes, or installs on developers' computers.
const fs = require('node:fs');
const path = require('node:path');
const commit = process.env.RENDER_GIT_COMMIT;

if (process.env.RENDER === 'true' && commit) {
    require('../services/health').checkServices().then(results => {
        const services = Object.fromEntries(results.map(({ name, ok }) => [name, ok]));
        const report = { commit, checkedAt: new Date().toISOString(), services };
        fs.writeFileSync(path.join(__dirname, '../.render-check.json'), JSON.stringify(report));
        console.log('Render build checks', services);
    }).catch(() => {
        // A temporary provider failure must not prevent the store from deploying.
        console.warn('Could not complete Render build checks');
    });
}
