export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-2.5 font-display text-xl font-bold" style={{ fontStretch: "118%" }}><span aria-hidden className="grid h-6 w-9 grid-cols-4 overflow-hidden rounded-sm">{["#eaf0fb", "#f06ab2", "#35c48d", "#6fb1f5"].map((c) => <i key={c} style={{ background: c }} />)}</span>Channel desk</div>
        <div className="panel p-6">{children}</div>
      </div>
    </main>
  );
}
