import type { Metadata } from "next";

import { SignInPage } from "../components/account-pages";

export const metadata: Metadata = { title: "Ingresar | FastPay", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return <SignInPage next={typeof next === "string" ? next : undefined} />;
}
