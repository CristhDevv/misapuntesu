import { redirect } from "next/navigation";
import { Flame } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { getOrBuildDailyDoseForUser } from "@/server/daily-dose-actions";
import { DailyDoseCard } from "@/components/study-plan/DailyDoseCard";

export default async function DailyDosePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?redirect=/dosis");
  }

  const dailyDose = await getOrBuildDailyDoseForUser(user.id).catch(() => null);

  return (
    <div className="space-y-6 pb-8">
      <header className="space-y-1">
        <p className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider">
          Aprendizaje activo diario
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1C1C1E] flex items-center gap-2">
          <Flame className="w-7 h-7 text-[#FF9500]" />
          <span>Dosis Diaria</span>
        </h1>
        <p className="text-xs sm:text-sm text-[#6E6E73]">
          3 conceptos nuevos y repasos rápidos al día, con avisos directo a tu celular.
        </p>
      </header>

      <DailyDoseCard initialDose={dailyDose} />
    </div>
  );
}
