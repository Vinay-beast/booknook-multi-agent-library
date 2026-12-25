import React, { useState } from 'react';
import { checkServices } from '../../lib/api';

export default function ServiceHealth({ token }) {
    const [report, setReport] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    async function run() {
        setBusy(true);
        setError('');
        setReport(null);
        try { setReport(await checkServices(token)); }
        catch { setError('Could not complete service checks. Check the backend logs.'); }
        finally { setBusy(false); }
    }

    return (
        <section className="card p-4 space-y-3">
            <div className="flex flex-wrap gap-3 justify-between items-center">
                <div>
                    <h3 className="font-semibold">AI service health</h3>
                    <p className="text-xs text-muted">Checks this backend using short test prompts that can use API quota.</p>
                </div>
                <button disabled={busy} onClick={run} className="btn-primary text-sm">
                    {busy ? 'Checking services...' : 'Test all services'}
                </button>
            </div>
            <div aria-live="polite">
                {error && <p className="text-red-700">{error}</p>}
                {report && <>
                    {report.services.map(service => (
                        <div key={service.name} className="flex justify-between text-sm py-1 border-b border-black/5">
                            <span>{service.name}</span>
                            <span className={service.ok ? 'text-green-700' : 'text-red-700'}>
                                {service.ok ? 'Connected' : 'Failed ' + service.detail}
                            </span>
                        </div>
                    ))}
                    <p className="text-sm mt-3">PostgreSQL index contains {report.index.pages} pages from {report.index.books} books.</p>
                </>}
            </div>
        </section>
    );
}
