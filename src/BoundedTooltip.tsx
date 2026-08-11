import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';

const EDGE_GAP = 8;
const TRIGGER_GAP = 6;
const MAX_WIDTH = 256;

interface TooltipPosition {
  left: number;
  top: number;
  width: number;
  visibility: CSSProperties['visibility'];
}

/**
 * A panel-safe tooltip. It is portalled to the viewport and clamped on every edge, so
 * neither a narrow card nor a scroll container can crop important help text.
 */
export default function BoundedTooltip({
  children,
  content,
  disabled = false,
  label,
  testId
}: {
  children: ReactElement<{ 'aria-describedby'?: string }>;
  content: ReactNode;
  disabled?: boolean;
  label: string;
  testId?: string;
}) {
  const id = useId();
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const open = !disabled && (hovered || focused);
  const [position, setPosition] = useState<TooltipPosition>({
    left: EDGE_GAP,
    top: EDGE_GAP,
    width: MAX_WIDTH,
    visibility: 'hidden'
  });

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.max(160, Math.min(MAX_WIDTH, window.innerWidth - EDGE_GAP * 2));
    const measuredHeight = tooltipRef.current?.getBoundingClientRect().height ?? 0;
    const left = Math.min(
      Math.max(EDGE_GAP, rect.left + rect.width / 2 - width / 2),
      Math.max(EDGE_GAP, window.innerWidth - width - EDGE_GAP)
    );
    const below = rect.bottom + TRIGGER_GAP;
    const top = measuredHeight > 0 && below + measuredHeight > window.innerHeight - EDGE_GAP
      ? Math.max(EDGE_GAP, rect.top - measuredHeight - TRIGGER_GAP)
      : below;
    // A zero height is a jsdom measurement limitation, not a reason to hide the help.
    // In a real panel the second branch above still flips against the measured height.
    setPosition({ left, top, width, visibility: 'visible' });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
  }, [open, content, place]);

  useEffect(() => {
    if (!open) return;
    const reposition = () => place();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, place]);

  return (
    <span
      ref={triggerRef}
      className="inline-flex"
      onMouseEnter={() => {
        if (!disabled) setHovered(true);
      }}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => {
        if (!disabled) setFocused(true);
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      {cloneElement(children, { 'aria-describedby': disabled ? undefined : id })}
      {open && createPortal(
        <div
          ref={tooltipRef}
          id={id}
          role="tooltip"
          data-testid={testId}
          aria-label={label}
          className="pointer-events-none fixed z-[100] rounded-md bg-gray-900 px-3 py-2 text-left text-xs font-normal normal-case leading-snug tracking-normal text-white shadow-lg dark:bg-gray-700"
          style={position}
        >
          {content}
        </div>,
        document.body
      )}
    </span>
  );
}
