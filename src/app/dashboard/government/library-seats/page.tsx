import LibrarySeatsManager from "@/components/payments/LibrarySeatsManager";

// Release 30 (track B): the entity's named library seats — holders, end dates, assign / replace / withdraw, buy more.
export default function LibrarySeatsPage() {
  return (
    <div className="mx-auto w-full max-w-4xl">
      <LibrarySeatsManager backHref="/dashboard/government" />
    </div>
  );
}
