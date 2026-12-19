import Studio from "@/components/Studio";
import { ToastProvider } from "@/components/ToastProvider";

export default function Home() {
  return <ToastProvider><Studio /></ToastProvider>;
}
