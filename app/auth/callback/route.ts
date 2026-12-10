import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getOrigin } from '@/lib/origin';

// Landing point for the email-confirmation link.
export async function GET(request: Request) {
  const origin = getOrigin(request);
  const code = new URL(request.url).searchParams.get('code');
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}/`);
  }
  return NextResponse.redirect(`${origin}/login?error=confirm`);
}
