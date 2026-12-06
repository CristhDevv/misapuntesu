"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Loader2, Users } from "lucide-react";
import { joinCohortByCodeAction } from "@/server/cohort-actions";

interface JoinCohortClientProps {
  cohortName: string;
  cohortDescription: string | null;
  inviteCode: string;
  memberCount: number;
  userName: string;
  isAlreadyMember: boolean;
}

export function JoinCohortClient({
  cohortName,
  cohortDescription,
  inviteCode,
  memberCount,
  userName,
  isAlreadyMember,
}: JoinCohortClientProps) {
  const router = useRouter();
  const [isJoining, setIsJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleJoin = async () => {
    setError(null);
    setIsJoining(true);
    try {
      const res = await joinCohortByCodeAction(inviteCode);
      if (!res.success) {
        setError(res.error);
        setIsJoining(false);
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("No pudimos completar tu ingreso al grupo. Intenta de nuevo.");
      setIsJoining(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-[#1C1C1E] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl border border-black/5 shadow-sm p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <span className="w-12 h-12 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center shrink-0">
            <Users className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#007AFF] uppercase tracking-wide">
              Invitación de grupo
            </p>
            <h1 className="text-xl font-bold tracking-tight text-[#1C1C1E] truncate">
              {cohortName}
            </h1>
          </div>
        </div>

        {cohortDescription && (
          <p className="text-sm text-[#636366] leading-relaxed">
            {cohortDescription}
          </p>
        )}

        <div className="rounded-2xl bg-[#F2F2F7] p-4 space-y-2 text-xs sm:text-sm text-[#3A3A3C]">
          <div className="flex items-center justify-between">
            <span className="text-[#636366]">Tu sesión actual</span>
            <span className="font-semibold text-[#1C1C1E]">{userName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#636366]">Código de grupo</span>
            <span className="font-mono font-semibold text-[#1C1C1E]">{inviteCode}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#636366]">Compañeros</span>
            <span className="font-semibold text-[#1C1C1E]">{memberCount}</span>
          </div>
        </div>

        {isAlreadyMember && (
          <div className="rounded-2xl bg-[#34C759]/10 border border-[#34C759]/20 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#1D7A34]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Ya haces parte de este grupo.</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/20 px-4 py-3 text-xs sm:text-sm font-medium text-[#D70015]"
          >
            {error}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleJoin}
            disabled={isJoining}
            className="w-full min-h-[48px] rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99]"
          >
            {isJoining ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Entrando al grupo...</span>
              </>
            ) : (
              <>
                <span>
                  {isAlreadyMember
                    ? `Abrir grupo ${cohortName}`
                    : `Unirme al grupo ${cohortName}`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <Link
            href="/"
            className="w-full min-h-[44px] rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#1C1C1E] text-sm font-semibold inline-flex items-center justify-center transition-colors"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}
