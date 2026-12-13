import React, { useEffect, useState } from 'react'

export const VersionBadge: React.FC = () => {
  const [version, setVersion] = useState<string>('dev')

  useEffect(() => {
    const loadVersion = async (): Promise<void> => {
      if (window.voxdev?.getAppVersion) {
        const v = await window.voxdev.getAppVersion()
        setVersion(v)
      }
    }
    loadVersion()
  }, [])

  return <span className="ide-version-badge">v{version}</span>
}

export default VersionBadge
