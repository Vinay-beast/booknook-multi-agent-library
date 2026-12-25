const scripts = new Map();

export function loadScript(url) {
    if (!scripts.has(url)) {
        scripts.set(url, new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = url;
            script.onload = resolve;
            script.onerror = () => {
                scripts.delete(url);
                script.remove();
                reject(new Error('Could not load ' + new URL(url).hostname + '. Please try again.'));
            };
            document.head.appendChild(script);
        }));
    }
    return scripts.get(url);
}

export async function loadPayments() {
    if (!window.Razorpay) await loadScript('https://checkout.razorpay.com/v1/checkout.js');
}

// Resolve only after verification or dismissal so the submit button stays locked.
export function openPayment(options) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const checkout = new window.Razorpay({
            ...options,
            handler(response) {
                if (settled) return;
                settled = true;
                Promise.resolve().then(() => options.handler(response)).then(resolve, reject);
            },
            modal: {
                ondismiss() {
                    if (settled) return;
                    settled = true;
                    resolve(null);
                }
            }
        });
        checkout.open();
    });
}
