import Link from "next/link";
import { Wordmark } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5">
      <Wordmark className="mb-6" />
      <h1 className="font-display text-2xl font-semibold">Não encontramos esta página.</h1>
      <p className="mt-2 text-ink-soft">Ela pode não existir ou não pertencer à sua conta.</p>
      <Link href="/" className="mt-6 inline-flex min-h-11 w-fit items-center rounded-lg bg-ink px-4 text-sm font-medium text-paper-raised">
        Voltar ao início
      </Link>
    </main>
  );
}
