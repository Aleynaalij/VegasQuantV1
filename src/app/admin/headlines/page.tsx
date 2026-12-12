import HeadlineQueue from "@/components/headline-queue";
export const metadata = {
  title: "Home headlines | Vegas Quant",
  robots: { index: false, follow: false },
};
export default function Page() {
  return <HeadlineQueue />;
}
