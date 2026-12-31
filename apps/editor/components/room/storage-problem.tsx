/** Says on the home page why the rooms cannot be read, for the owner who has to fix it. */
export function StorageProblem({ error }: { error: unknown }) {
  const { name, code } = error as { name?: string; code?: string }
  const missing = name === 'PostgresNotConnectedError'
  return (
    <div className="room-ui room-centre">
      <main className="glass room-form">
        <h1>{missing ? 'Storage is not connected yet' : 'The storage did not answer'}</h1>
        {missing ? (
          <p className="note">
            In Vercel, open this project, then Storage. Create a Neon database on the Free plan and
            connect it to this project. Then open Deployments and redeploy the newest one.
          </p>
        ) : (
          <p className="note">Wait a moment and try again. Problem code: {code ?? name}</p>
        )}
        <a className="button" href="/">
          Try again
        </a>
      </main>
    </div>
  )
}
