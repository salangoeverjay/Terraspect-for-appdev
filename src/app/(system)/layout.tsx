import { Shell } from "@/terraspec/shell.jsx";

/** Top bar, sidebar and page sheet around every TerraSpec screen. */
export default function SystemLayout({ children }: { children: React.ReactNode }) {
  return <Shell>{children}</Shell>;
}
