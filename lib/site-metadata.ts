const productionSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  "https://poimen.app";

const previewDeploymentUrl = process.env.VERCEL_URL
  ? `https://${process.env.VERCEL_URL}`
  : "";

export const siteMetadataBase = new URL(
  process.env.VERCEL_ENV === "production"
    ? productionSiteUrl
    : previewDeploymentUrl || productionSiteUrl
);

export function absoluteSiteUrl(path: string) {
  return new URL(path, siteMetadataBase).toString();
}
