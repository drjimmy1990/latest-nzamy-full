import { serializeJsonLd } from "@/lib/library/libraryMetadata";

/** One <script type="application/ld+json"> (serializeJsonLd escapes `<`, so no text closes it); nothing for null. */
export default function JsonLd({ data }: { data: Record<string, unknown> | null }) {
  if (!data) return null;
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
