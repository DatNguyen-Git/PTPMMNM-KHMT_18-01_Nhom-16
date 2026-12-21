import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';

export interface S2TSelectOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
}

interface S2TSelectProps {
  options: S2TSelectOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  compact?: boolean;
}

export const S2TSelect: React.FC<S2TSelectProps> = ({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  compact = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const selectedOption = options.find((opt) => opt.value === value);

  return (
    <div ref={containerRef} className={'relative ' + className}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={
          'flex items-center justify-between gap-2 w-full bg-slate-950/95 backdrop-blur-xl border border-cyan-500/25 rounded-xl shadow-2xl transition-all duration-200 hover:border-cyan-500/50 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 ' +
          (compact ? 'px-2.5 py-1 text-xs' : 'px-4 py-2.5 text-sm')
        }
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selectedOption?.icon}
          <span className="text-slate-200 truncate">{selectedOption?.label || 'Select...'}</span>
        </span>
        <ChevronDown
          className={
            'text-cyan-500 shrink-0 transition-transform duration-200 ' +
            (isOpen ? 'rotate-180 ' : '') +
            (compact ? 'h-3 w-3' : 'h-4 w-4')
          }
        />
      </button>

      {isOpen && (
        <div
          className="absolute z-50 w-full mt-2 bg-slate-950/95 backdrop-blur-xl border border-cyan-500/25 rounded-xl shadow-2xl py-1 max-h-72 overflow-y-auto"
          role="listbox"
          aria-label={ariaLabel}
        >
          {options.map((opt) => (
            <button
              type="button"
              key={opt.value}
              onClick={() => {
                onChange(opt.value);
                setIsOpen(false);
              }}
              className={
                'flex items-center justify-between gap-2 w-full text-left transition-colors hover:bg-cyan-950/30 ' +
                (compact ? 'px-2.5 py-1 text-xs ' : 'px-4 py-2 text-sm ') +
                (value === opt.value ? 'text-cyan-400' : 'text-slate-300')
              }
              role="option"
              aria-selected={value === opt.value}
            >
              <span className="flex items-center gap-2">
                {opt.icon}
                {opt.label}
              </span>
              {value === opt.value && <Check className="h-3.5 w-3.5 text-cyan-400 shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default S2TSelect;
