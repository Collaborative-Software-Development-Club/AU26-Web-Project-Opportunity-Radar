import './EditProfile.css'
import { useState } from 'react'
import { useApi } from "../../lib/api"
import type { UserProfileView } from '@radar/contracts'
import { useApiQuery } from '@/hooks/use-api-query'


type EditProfileProps = {
    onClose: () => void
    onSaved: () => void
    user: UserProfileView
}

export function EditProfile({ onClose, onSaved, user }: EditProfileProps) {
    const api = useApi()
    const {
        data: lookups,
        isLoading: lookupsLoading,
        error: lookupsError,
    } = useApiQuery("lookups", (api, signal) =>
        api.lookups.list({ signal })
    )

    const [isSaving, setIsSaving] = useState(false)
    const [error, setError] = useState("")
    const [name, setName] = useState(
        `${user.firstName} ${user.lastName}`.trim()
    )
    const [locationIds, setLocationIds] = useState(
        user.preferences.locations.map((location) => location.id))
    const [educationLevelIds, setEducationLevelIds] = useState(
        user.preferences.educationLevels.map((level) => level.id))
    const [fieldIds, setFieldIds] = useState(
        user.preferences.fields.map((field) => field.id))
    const [categoryIds, setCategoryIds] = useState(
        user.preferences.categories.map((category) => category.id))
    const [locationSearch, setLocationSearch] = useState("")

    async function handleSave() {
        if (!name.trim() || isSaving || lookupsLoading || lookupsError || !lookups) return

        setIsSaving(true)
        setError("")

        const [firstName, ...remainingNames] = name.trim().split(/\s+/)
        const lastName = remainingNames.join(" ")

        try {
            await api.users.updateMe({
                firstName,
                lastName,
                locationIds,
                educationLevelIds,
                fieldIds,
                categoryIds,
            })
            onSaved()
            onClose()
        } catch (error) {
            console.error("Failed to update profile:", error)
            setError("Failed to save your changes. Please try again.")
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <section className="edit-profile-overlay">
            <div className="edit-profile-card">
                <button type="button" className="edit-profile-close" onClick={onClose} aria-label="Close edit profile" disabled={isSaving}>
                        ×
                </button>
                <div className="edit-profile-header">
                    <h1>Edit Profile</h1>
                </div>

                <p>Update your personal information and opportunity preferences.</p>
                {lookupsLoading && <p>Loading preference options...</p>}

                {!!lookupsError && (
                    <p role="alert">
                        Unable to load preference options. Please try again.
                    </p>
                )}
                <div className="edit-profile-fields">
                    <div>
                        <label htmlFor="edit-name">Full Name</label>
                        <input
                            id="edit-name"
                            type="text"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            required
                        />
                    </div>

                    <div>
                        <label htmlFor="edit-email">Email</label>
                        <input
                            id="edit-email"
                            type="email"
                            value={user.email}
                            readOnly
                        />
                    </div>

                    <div>
                        <label htmlFor="edit-location">Location</label>

                        <input
                            id="edit-location"
                            type="search"
                            placeholder="Search for a location..."
                            value={locationSearch}
                            onChange={(event) =>
                                setLocationSearch(event.target.value)
                            }
                            disabled={lookupsLoading || !!lookupsError || isSaving}
                        />

                        <div className="edit-location-results">
                            {lookups?.data.locations
                                .filter((option) =>
                                    [option.city, option.stateRegion, option.country]
                                        .filter(Boolean)
                                        .join(", ")
                                        .toLowerCase()
                                        .includes(locationSearch.toLowerCase())
                                )
                                .map((option) => (
                                    <button
                                        key={option.id}
                                        type="button"
                                        className={`edit-profile-option ${
                                            locationIds.includes(option.id)
                                                ? "selected"
                                                : ""
                                        }`}
                                        aria-pressed={locationIds.includes(option.id)}
                                        disabled={lookupsLoading || !!lookupsError || isSaving}
                                        onClick={() =>
                                            setLocationIds((previous) =>
                                                previous.includes(option.id)
                                                    ? previous.filter((id) => id !== option.id)
                                                    : [...previous, option.id]
                                            )
                                        }
                                    >
                                        {[option.city, option.stateRegion, option.country]
                                            .filter(Boolean)
                                            .join(", ")}
                                    </button>
                                ))}
                        </div>

                        <p className="edit-profile-hint">
                            {locationIds.length} location(s) selected
                        </p>
                    </div>

                    <div>
                    <span id="edit-education-label">
                        Level of Education
                    </span>

                    <div
                        className="edit-profile-options"
                        role="group"
                        aria-labelledby="edit-education-label"
                    >
                        {lookups?.data.educationLevels.map((option) => (
                            <button
                                key={option.id}
                                type="button"
                                className={`edit-profile-option ${
                                    educationLevelIds.includes(option.id)
                                        ? "selected"
                                        : ""
                                }`}
                                aria-pressed={educationLevelIds.includes(option.id)}
                                disabled={lookupsLoading || !!lookupsError || isSaving}
                                onClick={() =>
                                    setEducationLevelIds((previous) =>
                                        previous.includes(option.id)
                                            ? previous.filter((id) => id !== option.id)
                                            : [...previous, option.id]
                                    )
                                }
                            >
                                {option.name}
                            </button>
                        ))}
                    </div>
                    </div>

                    <div>
                        <span id="edit-study-label">
                            Area of Study
                        </span>

                        <div
                            className="edit-profile-options"
                            role="group"
                            aria-labelledby="edit-study-label"
                        >
                            {lookups?.data.fields.map((option) => (
                                <button
                                    key={option.id}
                                    type="button"
                                    className={`edit-profile-option ${
                                        fieldIds.includes(option.id)
                                            ? "selected"
                                            : ""
                                    }`}
                                    aria-pressed={fieldIds.includes(option.id)}
                                    disabled={lookupsLoading || !!lookupsError || isSaving}
                                    onClick={() =>
                                        setFieldIds((previous) =>
                                            previous.includes(option.id)
                                                ? previous.filter((id) => id !== option.id)
                                                : [...previous, option.id]
                                        )
                                    }
                                >
                                    {option.name}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <span id="edit-category-label">
                            Looking For
                        </span>

                        <div
                            className="edit-profile-options"
                            role="group"
                            aria-labelledby="edit-category-label"
                        >
                            {lookups?.data.categories.map((option) => (
                                <button
                                    key={option.id}
                                    type="button"
                                    className={`edit-profile-option ${
                                        categoryIds.includes(option.id)
                                            ? "selected"
                                            : ""
                                    }`}
                                    aria-pressed={categoryIds.includes(option.id)}
                                    disabled={lookupsLoading || !!lookupsError || isSaving}
                                    onClick={() =>
                                        setCategoryIds((previous) =>
                                            previous.includes(option.id)
                                                ? previous.filter((id) => id !== option.id)
                                                : [...previous, option.id]
                                        )
                                    }
                                >
                                    {option.name}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {error && <p role="alert">{error}</p>}
                <div className="edit-profile-actions">
                    <button type="button" onClick={onClose}>
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={
                            isSaving ||
                            !name.trim() ||
                            lookupsLoading ||
                            !!lookupsError ||
                            !lookups
                        }
                    >
                        {isSaving ? "Saving..." : "Save Changes"}
                    </button>
                </div>
            </div>
        </section>
    )
}