import Image from "next/image";

// The brand panel of the sign-in pages is hidden on small screens, so the logo is repeated at the top of the form
export function MobileBrand() {
  return (
    <div className="mb-6 flex items-center gap-3 rounded-xl bg-brand-950 px-4 py-2 lg:hidden">
      <Image src="/logo.png" alt="HN QBank" width={342} height={240} className="h-10 w-auto" />
      <span className="text-sm font-semibold text-white">HN QBank Admin</span>
    </div>
  );
}
