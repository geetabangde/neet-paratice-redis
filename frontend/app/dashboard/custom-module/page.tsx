import type { Metadata } from "next";
import CustomModuleForm from "@/components/dashboard/CustomModuleForm";
import DashboardShell from "@/components/dashboard/DashboardShell";
import HeaderCrumbs from "@/components/dashboard/HeaderCrumbs";

export const metadata: Metadata = {
  title: "Create a Custom Module | HN QBank",
  robots: { index: false },
};

export default function CustomModulePage() {
  return (
    <DashboardShell title="QBank">
      <HeaderCrumbs trail={[{ label: "Custom Module" }, { label: "Create" }]} />

      <h1 className="mt-4 text-2xl font-bold">Create a Custom Module</h1>
      <p className="mt-1 text-xs">Customize an MCQ set by adding your own parameters</p>

      <CustomModuleForm />
    </DashboardShell>
  );
}
