const {withMainActivity,withAndroidManifest,withDangerousMod}=require('@expo/config-plugins')
const fs=require('node:fs')
const path=require('node:path')
module.exports=function withPeakHealth(config){
  const pkg=config.android.package
  config=withMainActivity(config,c=>{
    const src=c.modResults.contents
    if(!src.includes('HealthConnectPermissionDelegate')){
      if(!src.includes('super.onCreate('))throw Error('Cannot register health permissions')
      c.modResults.contents=src.replace(/super\.onCreate\([^\n]*\)/,'$&\n    dev.matinzd.healthconnect.permissions.HealthConnectPermissionDelegate.setPermissionDelegate(this)')
    }
    return c
  })
  config=withAndroidManifest(config,c=>{
    const app=c.modResults.manifest.application[0]
    const activity=pkg+'.PeakPrivacyActivity'
    const tag=(name)=>({$:{'android:name':name}})
    if(!app.activity.some(a=>a.$['android:name']===activity)){
      app.activity.push({$:{'android:name':activity,'android:exported':'true'},
        'intent-filter':[{action:[tag('androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE')]}]})
      app['activity-alias']=[...(app['activity-alias']||[]),{
        $:{'android:name':pkg+'.ViewPermissionUsageActivity','android:exported':'true','android:targetActivity':activity,'android:permission':'android.permission.START_VIEW_PERMISSION_USAGE'},
        'intent-filter':[{action:[tag('android.intent.action.VIEW_PERMISSION_USAGE')],category:[tag('android.intent.category.HEALTH_PERMISSIONS')]}]
      }]
    }
    return c
  })
  return withDangerousMod(config,['android',async c=>{
    const dir=path.join(c.modRequest.platformProjectRoot,'app/src/main/java',...pkg.split('.'))
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(path.join(dir,'PeakPrivacyActivity.kt'),`package ${pkg}

import android.app.Activity
import android.os.Bundle
import android.widget.TextView
import android.widget.ScrollView

class PeakPrivacyActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val content = TextView(this).apply {
      textSize = 18f
      setPadding(48, 90, 48, 48)
      text = "Peak and Health Connect\\n\\nPeak reads daily steps and active calories when you request a preview. You decide whether to save those totals to your Peak account. We do not request GPS, heart rate or permission to write.\\n\\nUse Devices in Peak to delete imports. Remove app permissions in Health Connect to stop access. Your source records are unaffected."
    }
    setContentView(ScrollView(this).apply { addView(content) })
  }
}
`)
    return c
  }])
}
