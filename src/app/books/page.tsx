import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getLibraryBooksList, getSubjectsList } from "@/server/queries";
import { LibraryView, type LibraryBookItem } from "@/components/books/LibraryView";

export const dynamic = "force-dynamic";

export default async function BooksPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const [books, subjects] = await Promise.all([
    getLibraryBooksList(user.id),
    getSubjectsList(user.id),
  ]);

  const serializedBooks: LibraryBookItem[] = books.map((b) => ({
    id: b.id,
    title: b.title,
    author: b.author,
    format: b.format,
    fileName: b.fileName,
    fileSizeBytes: b.fileSizeBytes,
    storageMode: b.storageMode,
    coverDataUrl: b.coverDataUrl,
    status: b.status,
    isFavorite: b.isFavorite,
    collectionName: b.collectionName,
    currentPage: b.currentPage,
    totalPages: b.totalPages,
    progressPercent: b.progressPercent,
    readingSeconds: b.readingSeconds,
    lastOpenedAt: b.lastOpenedAt ? b.lastOpenedAt.toISOString() : null,
    subjectId: b.subjectId,
    subject: b.subject,
    _count: b._count,
  }));

  return (
    <LibraryView
      initialBooks={serializedBooks}
      subjects={subjects.map((s) => ({
        id: s.id,
        name: s.name,
        emoji: s.emoji,
        color: s.color,
      }))}
    />
  );
}
