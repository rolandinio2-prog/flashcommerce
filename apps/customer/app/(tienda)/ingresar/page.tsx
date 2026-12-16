import type { Metadata } from "next";

import { SignInPage } from "../components/account-pages";

export const metadata: Metadata = { title: "Ingresar | FastPay", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next, paso, error } = await searchParams;
  return <SignInPage next={typeof next === "string" ? next : undefined} fromProvider={paso === "datos"}
    failed={error === "google" ? "GOOGLE" : error === "apple" ? "APPLE" : undefined} />;
}
