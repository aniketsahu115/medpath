import Link from "next/link";
export default function NotFound() { return <div className="card py-10 text-center"><h1 className="text-lg font-semibold">Record not found</h1><p className="my-3 text-sm text-mute">It may not exist, or your role may not have access to it.</p><Link className="btn" href="/">Go to dashboard</Link></div>; }
