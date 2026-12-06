import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Test na telefonie w trybie dev: adres laptopa w sieci hotspotu telefonu.
  // Dotyczy tylko `next dev`; po zmianie IP wpisz nowy adres.
  allowedDevOrigins: ['10.42.93.250'],
};

export default nextConfig;
