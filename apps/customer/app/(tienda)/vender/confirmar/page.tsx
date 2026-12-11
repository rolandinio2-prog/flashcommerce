import SignupConfirm from '../../components/signup-confirm';

export const metadata = { title: 'Confirmar correo | FastPay', robots: { index: false, follow: false } };

type Params = { token?: string | string[] };

export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Params> }) {
  const t = (await searchParams).token;
  return <SignupConfirm token={(Array.isArray(t) ? t[0] : t) ?? ''} />;
}
