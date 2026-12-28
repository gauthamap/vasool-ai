import "./globals.css";
export const metadata = {
  title: "Vasool AI",
  description:
    "AI-powered multilingual payment collection assistant for businesses.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
