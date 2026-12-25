import { useState } from 'react';
import toast from 'react-hot-toast';
import { addAddress } from '../lib/api';

const fields = [
    ['label', 'Address label', 'off'],
    ['recipient', 'Full name', 'name'],
    ['street', 'Street address', 'street-address'],
    ['city', 'City', 'address-level2'],
    ['state', 'State', 'address-level1'],
    ['zip', 'PIN / ZIP code', 'postal-code'],
];

export default function AddressForm({ token, onSave, onCancel }) {
    const [saving, setSaving] = useState(false);

    async function submit(event) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const address = Object.fromEntries(fields.map(([key]) => [key, form.get(key).trim()]));
        if (Object.values(address).some(value => !value)) return toast.error('Fill in every address field');
        setSaving(true);
        try {
            const { id } = await addAddress(token, address);
            onSave({ ...address, id });
            toast.success('Address added');
        } catch (error) {
            toast.error(error.message || 'Failed to add address');
        } finally {
            setSaving(false);
        }
    }

    return (
        <form onSubmit={submit} className="card p-4 mt-3 space-y-3">
            <h3 className="font-semibold">New address</h3>
            <div className="grid sm:grid-cols-2 gap-3">
                {fields.map(([key, label, autocomplete]) => (
                    <label key={key} className={key === 'street' || key === 'zip' ? 'sm:col-span-2' : ''}>
                        <span className="form-label">{label}</span>
                        <input name={key} defaultValue={key === 'label' ? 'Home' : ''} autoComplete={autocomplete}
                            className="field py-2.5" required />
                    </label>
                ))}
            </div>
            <div className="flex gap-2">
                <button type="submit" disabled={saving} className="btn-primary text-sm">Save</button>
                <button type="button" disabled={saving} onClick={onCancel} className="btn-ghost text-sm">Cancel</button>
            </div>
        </form>
    );
}
