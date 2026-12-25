export default function Brand() {
    return (
        <span className="inline-flex items-center gap-1.5 sm:gap-2.5 font-display text-lg min-[400px]:text-2xl font-bold tracking-tight text-ink">
            <img className="w-7 h-7 min-[400px]:w-9 min-[400px]:h-9" src={import.meta.env.BASE_URL + 'favicon.svg'} width="36" height="36" alt="" />
            BookNook
        </span>
    );
}
