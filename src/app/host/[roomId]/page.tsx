import { Suspense } from "react";
import { HostScreen, Loading } from "@/components/HostScreen";

async function Host({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return <HostScreen roomId={roomId.toUpperCase()} />;
}

export default function Page({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense fallback={<Loading />}>
      <Host params={params} />
    </Suspense>
  );
}
