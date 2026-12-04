import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getLibraryBookById, getSubjectsList } from "@/server/queries";
import { UniversalReaderView } from "@/components/books/UniversalReaderView";

export const dynamic = "force-dynamic";

export default async function ReaderBookPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const { id } = await params;
  const [book, subjects] = await Promise.all([
    getLibraryBookById(id, user.id),
    getSubjectsList(user.id),
  ]);

  if (!book) {
    notFound();
  }

  return (
    <UniversalReaderView
      book={{
        id: book.id,
        title: book.title,
        author: book.author,
        format: book.format,
        fileName: book.fileName,
        storageMode: book.storageMode,
        storagePath: book.storagePath,
        lastLocation: book.lastLocation,
        currentPage: book.currentPage,
        totalPages: book.totalPages,
        progressPercent: book.progressPercent,
        prefsJson: book.prefsJson,
        subjectId: book.subjectId,
        subject: book.subject,
        highlights: book.highlights.map((h) => ({
          id: h.id,
          bookId: h.bookId,
          color: h.color,
          quote: h.quote,
          note: h.note,
          location: h.location,
          chapterLabel: h.chapterLabel,
          pageNumber: h.pageNumber,
          createdAt: h.createdAt.toISOString(),
        })),
        bookmarks: book.bookmarks.map((bm) => ({
          id: bm.id,
          bookId: bm.bookId,
          label: bm.label,
          location: bm.location,
          pageNumber: bm.pageNumber,
          createdAt: bm.createdAt.toISOString(),
        })),
      }}
      subjects={subjects.map((s) => ({
        id: s.id,
        name: s.name,
        emoji: s.emoji,
      }))}
    />
  );
}
