import { useEffect, useState } from 'react';
import { warmApi } from '../lib/api';
import room from '../assets/reading-room.webp';
import smallRoom from '../assets/reading-room-small.webp';
import Brand from './Brand';

export default function AuthLayout({ title, description, loading, children }) {
    const [slow, setSlow] = useState(false);
    useEffect(() => { warmApi(); }, []);
    useEffect(() => {
        if (!loading) { setSlow(false); return; }
        const timer = setTimeout(() => setSlow(true), 4000);
        return () => clearTimeout(timer);
    }, [loading]);

    return (
        <main className="min-h-dvh grid md:grid-cols-2 bg-[#fffcf7]">
            <div className="relative h-[clamp(7rem,21svh,14rem)] md:h-auto bg-brand-soft">
                <picture>
                    <source media="(max-width: 767px)" srcSet={smallRoom} />
                    <img alt="" src={room} className="absolute inset-0 h-full w-full object-cover object-[center_73%] md:object-center" />
                </picture>
            </div>
            <div className="grid place-items-center px-6 py-7 md:px-9 md:py-12">
                <div className="w-full max-w-[390px]">
                    <Brand />
                    <h1 className="text-4xl lg:text-[2.8rem] mt-6 md:mt-12">{title}</h1>
                    <p className="text-muted text-[15px] mt-2 mb-7">{description}</p>
                    {children}
                    {slow && <p className="mt-4 text-sm text-center text-muted" role="status">
                        {loading === 'preparing' ? 'Loading Google sign-in. Check your connection if this takes too long.' :
                            loading === 'google' ? 'Complete sign-in in the Google window.' :
                            'Connecting to BookNook. The first request can take a little longer.'}
                    </p>}
                </div>
            </div>
        </main>
    );
}
