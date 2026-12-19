export function ScriberrTextLogo({ className = "" }: { className?: string }) {
  return (
    <span
      className={`${className} font-extrabold tracking-tight bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500 bg-clip-text text-transparent`}
      aria-label="S2T"
    >
      S2T
    </span>
  );
}
