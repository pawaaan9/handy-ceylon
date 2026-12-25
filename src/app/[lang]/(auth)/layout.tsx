/** Auth pages render their own split-screen shell (features/auth/components/auth-shell). */
export default function AuthLayout({ children }: LayoutProps<"/[lang]">) {
  return children;
}
