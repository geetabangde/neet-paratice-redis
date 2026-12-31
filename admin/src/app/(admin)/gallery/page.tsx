import type { Metadata } from "next";
import { GalleryPage } from "@/components/gallery/image-gallery";

export const metadata: Metadata = {
  title: "Image gallery",
};

export default function ImageGalleryPage() {
  return <GalleryPage />;
}
