import Link from 'next/link';

export const metadata = { title: 'Privacy Policy | Running Tracker' };

export default function PrivacyPage() {
  return <main className="page" style={{ maxWidth: 760, margin: '0 auto', padding: 24 }}>
    <h1>Running Tracker Privacy Policy</h1>
    <p className="sub">Last updated: 17 December 2026</p>
    <section className="card" style={{ marginTop: 20 }}>
      <h2>Information we store</h2>
      <p>Running Tracker stores your email address for sign-in, your display name, and running information you or your coach enter, including mileage, time-trial splits, and heart-rate values.</p>
      <h2>How team data is used</h2>
      <p>Your running information is used to show your progress and team comparisons. Signed-in members of your running team can view team running data in the application. Coaches can manage team records.</p>
      <h2>Service providers</h2>
      <p>The application uses Supabase for account authentication and database hosting, and Vercel to host the web application. These providers process data to deliver the service. Running Tracker does not use advertising or sell personal information.</p>
      <h2>Retention and deletion</h2>
      <p>Your account and running records are kept while your account remains active. You can initiate deletion in the app or on the <Link href="/delete-account">account deletion page</Link>. This removes your account, linked runner profile, mileage, and time trials. Copies retained temporarily in provider backups may expire under their backup schedules.</p>
      <h2>Privacy questions</h2>
      <p>For questions about your team data, contact your team coach through the communication channel your team uses.</p>
      <h2>Changes</h2>
      <p>We may update this policy as the application changes. The latest version will be available on this page.</p>
    </section>
    <p style={{ marginTop: 18 }}><Link href="/login">Return to Running Tracker</Link></p>
  </main>;
}
