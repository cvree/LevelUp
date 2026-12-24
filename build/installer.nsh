; Uninstalling (not updating): give Overwatch its own frame rate back first, while LevelUp is still here to do it.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --restore-games'
  ${endif}
!macroend
