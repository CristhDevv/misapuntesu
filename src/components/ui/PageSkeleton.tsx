interface PageSkeletonProps {
  variant?: "dashboard" | "cards" | "list" | "schedule";
}

export function PageSkeleton({ variant = "cards" }: PageSkeletonProps) {
  return (
    <div
      aria-busy="true"
      aria-label="Cargando contenido"
      className="space-y-6 animate-pulse w-full min-w-0"
    >
      {/* Cabecera estilo Apple HIG */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-3 w-28 rounded-full bg-black/10" />
          <div className="h-7 w-52 max-w-full rounded-2xl bg-black/10" />
          <div className="h-3.5 w-72 max-w-full rounded-full bg-black/5" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-10 w-28 rounded-2xl bg-white border border-black/5" />
          <div className="h-10 w-32 rounded-2xl bg-black/10" />
        </div>
      </div>

      {variant === "dashboard" && (
        <div className="space-y-5">
          <div className="h-44 rounded-3xl bg-white border border-black/5 p-5 space-y-4">
            <div className="h-5 w-44 rounded-full bg-black/10" />
            <div className="h-3.5 w-64 max-w-full rounded-full bg-black/5" />
            <div className="h-11 w-full sm:w-52 rounded-2xl bg-black/10" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 rounded-2xl bg-white border border-black/5 p-4 space-y-2.5"
              >
                <div className="h-4 w-3/4 rounded-full bg-black/10" />
                <div className="h-3 w-1/2 rounded-full bg-black/5" />
              </div>
            ))}
          </div>
        </div>
      )}

      {variant === "cards" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-52 rounded-3xl bg-white border border-black/5 p-5 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between">
                <div className="h-6 w-24 rounded-full bg-black/10" />
                <div className="h-6 w-6 rounded-full bg-black/5" />
              </div>
              <div className="space-y-2">
                <div className="h-4 w-4/5 rounded-full bg-black/10" />
                <div className="h-3.5 w-2/3 rounded-full bg-black/5" />
              </div>
              <div className="h-4 w-28 rounded-full bg-black/5" />
            </div>
          ))}
        </div>
      )}

      {variant === "list" && (
        <div className="space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-22 rounded-2xl bg-white border border-black/5 p-4 flex items-center justify-between gap-4"
            >
              <div className="space-y-2 flex-1 min-w-0">
                <div className="h-4 w-56 max-w-full rounded-full bg-black/10" />
                <div className="h-3 w-36 rounded-full bg-black/5" />
              </div>
              <div className="h-9 w-20 rounded-xl bg-black/10 shrink-0" />
            </div>
          ))}
        </div>
      )}

      {variant === "schedule" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-72 rounded-3xl bg-white border border-black/5 p-4 space-y-3"
            >
              <div className="h-4 w-24 rounded-full bg-black/10" />
              <div className="h-20 rounded-2xl bg-black/5" />
              <div className="h-20 rounded-2xl bg-black/5" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
