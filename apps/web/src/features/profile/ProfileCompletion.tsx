export function ProfileCompletion({ percentage }: { percentage: number }) {
    return (
            <section className="profile-completion">
                <div className="completion-heading">
                    <h2>Profile Completion</h2>
                    <span>{percentage}%</span>
                </div>

                <div className="progress-bar" role="progressbar" aria-label="Profile completion" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}>
                    <div
                        className="progress"
                        style={{ width: `${percentage}%` }}
                    ></div>
                </div>

                <p className="blurb">
                    {percentage === 100
                        ? "Your profile is complete!"
                        :"Add the missing details in Edit Profile to reach 100%."}
                </p>
            </section>
    )
}