import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizeInviteCode } from "@/lib/cohort";
import { AuthView } from "@/components/auth/AuthView";

export const metadata = {
  title: "Crear cuenta | MisApuntesU",
  description: "Crea tu espacio universitario en MisApuntesU.",
};

interface RegisterPageProps {
  searchParams?: Promise<{ invite?: string }>;
}

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const resolvedParams = searchParams ? await searchParams : {};
  const normalizedInvite = resolvedParams?.invite
    ? normalizeInviteCode(resolvedParams.invite)
    : "";

  const user = await getCurrentUser();
  if (user) {
    if (normalizedInvite) {
      redirect(`/join/${encodeURIComponent(normalizedInvite)}`);
    }
    redirect("/");
  }

  let cohortPreviewName: string | null = null;
  let cohortPreviewDescription: string | null = null;

  if (normalizedInvite) {
    const cohort = await prisma.cohortGroup.findUnique({
      where: { inviteCode: normalizedInvite },
      select: { name: true, description: true },
    });
    if (cohort) {
      cohortPreviewName = cohort.name;
      cohortPreviewDescription = cohort.description;
    }
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F2F2F7]" />}>
      <AuthView
        initialMode="register"
        initialInviteCode={normalizedInvite || undefined}
        cohortPreviewName={cohortPreviewName}
        cohortPreviewDescription={cohortPreviewDescription}
      />
    </Suspense>
  );
}
