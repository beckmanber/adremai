import Link from "next/link";
import { LegalLinks } from "@/components/legal-blocks";
import { Suspense } from "react";
import { Wordmark } from "@/components/ui";
import { ErasedNotice } from "./erased-notice";
import { LoginForm } from "./login-form";

export default function EntrarPage() {
  return (
    <main className="login-shell mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <Link href="/" aria-label="Adremai, início"><Wordmark className="mb-8 text-2xl" /></Link>
      <Suspense>
        <ErasedNotice />
      </Suspense>
      <h1 className="font-display text-3xl leading-tight font-semibold">Entre para continuar com seu cofundador.</h1>
      <p className="mt-3 text-ink-soft">Da ideia à empresa no ar. A marca e o site saem de graça.</p>
      <Suspense>
        <LoginForm />
      </Suspense>
      <LegalLinks className="mt-8 justify-center" />
    </main>
  );
}
