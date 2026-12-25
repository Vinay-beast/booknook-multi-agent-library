// Shared by React, checkout and the shopping assistant. Round per unit in paise.
export const shippingOptions = [
    { value: 'standard', label: 'Standard (5 days)', fee: 30, days: 5 },
    { value: 'express', label: 'Express (3 days)', fee: 70, days: 3 },
    { value: 'priority', label: 'Priority (1 day)', fee: 120, days: 1 },
];
export const COD_FEE = 10;
export const rentalPercent = (days) => (Number(days) === 60 ? 50 : 35);
export function unitPrice(price, mode, days) {
    const paise = Math.round(Number(price) * 100);
    return (mode === 'rent' ? Math.round((paise * rentalPercent(days)) / 100) : paise) / 100;
}
export function fees(mode, speed, method) {
    const option = shippingOptions.find((o) => o.value === speed) ?? shippingOptions[0];
    return mode === 'buy'
        ? { shippingFee: option.fee, codFee: method === 'cod' ? COD_FEE : 0, etaDays: option.days }
        : { shippingFee: 0, codFee: 0, etaDays: 0 };
}
