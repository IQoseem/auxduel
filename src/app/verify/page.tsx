import { Suspense } from "react";
import { VerifyScreen } from "@/components/VerifyScreen";

async function Verify({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  return <VerifyScreen initialHash={first(q.payment_hash)} initialPreimage={first(q.preimage)} />;
}

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<VerifyScreen />}>
      <Verify searchParams={searchParams} />
    </Suspense>
  );
}
