import { Suspense } from "react";
import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizeInviteCode } from "@/lib/cohort";
import { AuthView } from "@/components/auth/AuthView";
import { JoinCohortClient } from "./JoinCohortClient";

export const metadata = {
  title: "Unirme a un grupo | MisApuntesU",
  description: "Únete al grupo de tu carrera con un solo clic.",
};

interface JoinCohortPageProps {
  params: Promise<{ code: string }>;
}

export default async function JoinCohortPage({ params }: JoinCohortPageProps) {
  const { code } = await params;
  const normalizedCode = normalizeInviteCode(decodeURIComponent(code || ""));

  const cohort = normalizedCode
    ? await prisma.cohortGroup.findUnique({
        where: { inviteCode: normalizedCode },
        select: {
          id: true,
          name: true,
          description: true,
          inviteCode: true,
          _count: { select: { members: true } },
        },
      })
    : null;

  if (!cohort) {
    return (
      <div className="min-h-screen bg-[#F2F2F7] text-[#1C1C1E] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl border border-black/5 shadow-sm p-6 sm:p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-[#FF3B30]/10 text-[#FF3B30] flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight">
              Código de invitación no encontrado
            </h1>
            <p className="text-sm text-[#636366]">
              El enlace o código <span className="font-mono font-semibold">{normalizedCode || "—"}</span> no
              corresponde a ningún grupo activo. Pídele a tu monitor que revise el enlace.
            </p>
          </div>
          <div className="space-y-2.5 pt-2">
            <Link
              href="/register"
              className="w-full min-h-[48px] rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-semibold inline-flex items-center justify-center transition-colors"
            >
              Crear mi cuenta
            </Link>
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

  const user = await getCurrentUser();

  if (user) {
    const existingMember = await prisma.cohortMember.findUnique({
      where: {
        cohortId_userId: {
          cohortId: cohort.id,
          userId: user.id,
        },
      },
      select: { id: true },
    });

    return (
      <JoinCohortClient
        cohortName={cohort.name}
        cohortDescription={cohort.description}
        inviteCode={cohort.inviteCode}
        memberCount={cohort._count.members}
        userName={user.name}
        isAlreadyMember={Boolean(existingMember)}
      />
    );
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F2F2F7]" />}>
      <AuthView
        initialMode="register"
        initialInviteCode={cohort.inviteCode}
        cohortPreviewName={cohort.name}
        cohortPreviewDescription={cohort.description}
      />
    </Suspense>
  );
}
