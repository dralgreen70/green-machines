import type { Metadata } from "next";
import UploadResults from "@/components/uploads/UploadResults";

export const metadata: Metadata = {
  title: "Upload results | The Green Machines",
  description: "Add a meet from the results file: we find your swimmers, skip duplicates, and build the recap.",
  robots: { index: false },
};

export default function UploadPage() {
  return <UploadResults />;
}
