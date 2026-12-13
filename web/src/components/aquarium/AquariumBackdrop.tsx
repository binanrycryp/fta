import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Aquarium } from './engine';

export interface AquariumHandle {
  /** fish swim to the text caret */
  caretAt: (field: HTMLTextAreaElement | null) => void;
  /** fish dive into the prompt box */
  dartFrom: (box: HTMLElement | null) => void;
}

let measureCtx: CanvasRenderingContext2D | null = null;

function caretPoint(canvas: HTMLCanvasElement, field: HTMLTextAreaElement) {
  const cref = canvas.getBoundingClientRect();
  const tref = field.getBoundingClientRect();
  const cs = window.getComputedStyle(field);
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  const padL = parseFloat(cs.paddingLeft || '0');
  const padT = parseFloat(cs.paddingTop || '0');
  const lineHeight = parseFloat(cs.lineHeight || '') || parseFloat(cs.fontSize || '12') * 1.5;
  const before = field.value.slice(0, field.selectionStart ?? field.value.length);
  const lines = before.split('\n');
  let width = 0;
  if (measureCtx) {
    measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    width = measureCtx.measureText(lines[lines.length - 1]).width;
  }
  return {
    x: tref.left - cref.left + padL + Math.min(width, Math.max(10, tref.width - padL * 2)),
    y: tref.top - cref.top + padT + (lines.length - 1) * lineHeight + lineHeight * 0.5,
  };
}

/** Pixel-art aquarium canvas used as the ambient stage behind the composer. */
export const AquariumBackdrop = forwardRef<AquariumHandle>(function AquariumBackdrop(_, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const aquaRef = useRef<Aquarium | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      caretAt: (field) => {
        const aqua = aquaRef.current;
        const canvas = canvasRef.current;
        if (!aqua || !canvas || !field) return;
        const p = caretPoint(canvas, field);
        aqua.attractCaret(p.x, p.y);
      },
      dartFrom: (box) => {
        const aqua = aquaRef.current;
        const canvas = canvasRef.current;
        if (!aqua || !canvas) return;
        const cref = canvas.getBoundingClientRect();
        const bref = box?.getBoundingClientRect();
        aqua.dartInto(
          bref ? bref.left - cref.left + bref.width / 2 : cref.width / 2,
          bref ? bref.top - cref.top + bref.height / 2 : cref.height / 2,
        );
      },
    }),
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const aqua = new Aquarium(canvas);
    aquaRef.current = aqua;

    const stage = canvas.parentElement ?? canvas;
    const applySize = () => {
      const rect = stage.getBoundingClientRect();
      aqua.resize(rect.width, rect.height, Math.min(2, window.devicePixelRatio || 1));
    };
    applySize();
    aqua.start();

    const ro = new ResizeObserver(applySize);
    ro.observe(stage);

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
      aqua.setPointer(e.clientX - rect.left, e.clientY - rect.top, inside);
    };
    window.addEventListener('pointermove', onMove);

    const onVisibility = () => {
      if (document.hidden) aqua.stop();
      else aqua.start();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      ro.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVisibility);
      aqua.destroy();
      aquaRef.current = null;
    };
  }, []);

  return <canvas ref={canvasRef} className="aq-canvas" aria-hidden="true" />;
});
