export function ScriberrIcon({ className = "h-8 w-auto" }: { className?: string }) {
  return (
    <img
      src="/s2t-logo.png"
      alt="S2T Logo"
      className={`${className} object-contain select-none drop-shadow-[0_0_12px_rgba(6,182,212,0.38)]`}
    />
  );
}

export function ScriberrLogo({ className = "", onClick }: { className?: string; onClick?: () => void }) {
  const clickable = typeof onClick === 'function';

  return (
    <div
      className={`${className} flex items-center gap-2.5 ${clickable ? 'cursor-pointer hover:opacity-95 focus:opacity-95 outline-none' : ''}`}
      role={clickable ? 'button' as const : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (!clickable) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.();
        }
      }}
    >
      <ScriberrIcon className="h-8 sm:h-9 w-auto transition-transform duration-200 hover:scale-[1.03]" />
      <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold tracking-wide bg-gradient-to-r from-cyan-500/15 via-blue-500/15 to-violet-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/25">
        Kho ghi âm AI
      </span>
    </div>
  );
}
