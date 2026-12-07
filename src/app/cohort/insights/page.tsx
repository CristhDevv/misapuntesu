import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ShieldAlert } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { checkCohortLeaderAccess } from "@/lib/cohort-security";
import { getCohortContextForUser } from "@/server/cohort-queries";
import { getCohortFrictionHeatmapAction } from "@/server/telemetry-actions";
import { CohortFrictionHeatmapView } from "@/components/cohort/CohortFrictionHeatmapView";

export const dynamic = "force-dynamic";

export default async function CohortInsightsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const cohortContext = await getCohortContextForUser(user.id);
  const activeCohort = cohortContext?.activeCohort ?? null;

  if (!activeCohort) {
    return (
      <div className="max-w-3xl mx-auto space-y-4 py-6">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#007AFF] hover:bg-black/5"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Volver a Hoy</span>
        </Link>

        <div className="rounded-3xl border border-black/10 bg-white p-6 shadow-sm space-y-2">
          <h1 className="text-lg font-bold text-[#1C1C1E]">
            Mapa de calor del grupo
          </h1>
          <p className="text-xs text-[#636366] leading-relaxed">
            Aún no perteneces a un grupo de carrera activo. Únete o crea un grupo desde la pantalla Hoy para ver estadísticas académicas.
          </p>
        </div>
      </div>
    );
  }

  const leaderCheck = await checkCohortLeaderAccess(user.id, activeCohort.cohortId);
  if (!leaderCheck.ok) {
    return (
      <div className="max-w-3xl mx-auto space-y-4 py-6" data-testid="cohort-insights-forbidden">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#007AFF] hover:bg-black/5"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Volver a Hoy</span>
        </Link>

        <div className="rounded-3xl border border-red-200 bg-white p-6 shadow-sm space-y-3">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-2xl bg-red-50 text-[#D70015] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </span>
            <div className="space-y-1">
              <h1 className="text-base font-bold text-[#1C1C1E]">
                Acceso restringido (403)
              </h1>
              <p className="text-xs text-[#636366] leading-relaxed">
                El mapa de calor de temas difíciles solo está disponible para el Monitor o Co-Monitor del grupo.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const heatmapRes = await getCohortFrictionHeatmapAction({
    cohortId: activeCohort.cohortId,
  });

  if (!heatmapRes.success || !heatmapRes.data) {
    return (
      <div className="max-w-3xl mx-auto space-y-4 py-6">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#007AFF] hover:bg-black/5"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Volver a Hoy</span>
        </Link>

        <div className="rounded-3xl border border-red-200 bg-white p-6 shadow-sm space-y-2">
          <h1 className="text-base font-bold text-[#1C1C1E]">
            No se pudo cargar el mapa de calor
          </h1>
          <p className="text-xs text-[#636366]">
            {heatmapRes.success ? "Datos no disponibles." : heatmapRes.error}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-12 animate-in fade-in duration-150">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#007AFF] hover:bg-black/5 shadow-2xs"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Volver a Hoy</span>
        </Link>
        <h1 className="text-lg sm:text-xl font-bold text-[#1C1C1E]">
          Mapa de calor del grupo
        </h1>
      </div>

      <CohortFrictionHeatmapView
        cohortId={activeCohort.cohortId}
        cohortName={activeCohort.cohortName}
        initialData={heatmapRes.data}
      />
    </div>
  );
}
