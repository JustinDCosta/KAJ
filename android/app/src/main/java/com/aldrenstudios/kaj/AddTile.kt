package com.aldrenstudios.kaj

import android.annotation.SuppressLint
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Quick Settings tile "Remind me" */
class AddTile : TileService() {
    override fun onStartListening() {
        qsTile?.run {
            state = Tile.STATE_INACTIVE
            updateTile()
        }
    }

    override fun onClick() = unlockAndRun(::write)

    @SuppressLint("StartActivityAndCollapseDeprecated")
    private fun write() {
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(MainActivity.add(this))
        else @Suppress("DEPRECATION") startActivityAndCollapse(MainActivity.adding(this))
    }
}
