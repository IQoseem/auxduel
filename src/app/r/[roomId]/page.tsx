import { Suspense } from "react";
import { GuestScreen } from "@/components/GuestScreen";
import { Loading } from "@/components/HostScreen";

async function Guest({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return <GuestScreen roomId={roomId.toUpperCase()} />;
}

export default function Page({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense fallback={<Loading />}>
      <Guest params={params} />
    </Suspense>
  );
}
