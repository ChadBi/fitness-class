"use client";

export function PrintButton({ label = "打印" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="btn-ghost py-1.5 text-[12px] print:hidden"
    >
      {label}
    </button>
  );
}
