import { redirect } from "next/navigation";
import { Swords } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { getHeroDashboardData } from "@/server/rpg-actions";
import { AcademiaQuestArena } from "@/components/rpg/AcademiaQuestArena";

export default async function DailyDosePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?redirect=/dosis");
  }

  const dashboard = await getHeroDashboardData(user.id).catch(() => null);

  return (
    <div className="space-y-5 pb-10">
      <header className="space-y-1">
        <p className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider">
          Academia Quest · Arena Diaria
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1C1C1E] flex items-center gap-2">
          <Swords className="w-7 h-7 text-[#007AFF]" />
          <span>Dosis Diaria</span>
        </h1>
        <p className="text-xs sm:text-sm text-[#6E6E73]">
          Vence 3 conceptos al día, inflige daño al Jefe Semanal y desbloquea reliquias para tu
          Cazador.
        </p>
      </header>

      <AcademiaQuestArena initialData={dashboard} />
    </div>
  );
}
