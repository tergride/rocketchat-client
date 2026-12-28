use crate::net::{Failure, Network};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::time::Duration;

const RELEASES: &str =
    "https://api.github.com/repos/tergride/rocketchat-client/releases?per_page=100";
const INVALID: Failure = "update-unavailable";

#[derive(Deserialize)]
struct Asset {
    name: String,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Offer {
    version: String,
    installable: bool,
}

impl Release {
    fn version(&self, beta: bool) -> Option<Version> {
        if self.draft || self.prerelease && !beta {
            return None;
        }
        let version = Version::parse(self.tag_name.strip_prefix('v')?).ok()?;
        if !version.build.is_empty() || self.prerelease == version.pre.is_empty() {
            return None;
        }
        if self.prerelease {
            let number = version.pre.as_str().strip_prefix("beta.")?;
            if !number.bytes().all(|c| c.is_ascii_digit()) || number.parse::<u32>().ok()? == 0 {
                return None;
            }
        }
        Some(version)
    }
}

#[cfg(desktop)]
fn package() -> Option<&'static str> {
    use tauri::utils::{config::BundleType, platform::bundle_type};
    match (bundle_type()?, std::env::consts::ARCH) {
        (BundleType::Nsis, "x86_64") => Some("windows-x64.exe"),
        (BundleType::Deb, "x86_64") => Some("linux-x64.deb"),
        (BundleType::App, "x86_64") => Some("macos-x64.app.tar.gz"),
        (BundleType::App, "aarch64") => Some("macos-arm64.app.tar.gz"),
        _ => None,
    }
}

#[cfg(mobile)]
fn package() -> Option<&'static str> {
    None
}

fn select(
    releases: &[Release],
    current: &Version,
    beta: bool,
    target: Option<&str>,
) -> Option<Offer> {
    let (version, release) = releases
        .iter()
        .filter_map(|release| {
            let v = release.version(beta)?;
            (v > *current).then_some((v, release))
        })
        .max_by(|a, b| a.0.cmp(&b.0))?;
    let has = |name: &str| release.assets.iter().any(|asset| asset.name == name);
    let installable = target.is_some_and(|target| {
        has("updater.json") && has(&format!("RocketChat-Client-{version}-{target}"))
    });
    Some(Offer {
        version: version.to_string(),
        installable,
    })
}

async fn latest(net: &Network, current: &Version, beta: bool) -> Result<Option<Offer>, Failure> {
    // No Rocket.Chat credentials, workspace addresses or user identifiers belong in this request.
    let mut res = net
        .client
        .get(RELEASES)
        .timeout(Duration::from_secs(20))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|_| INVALID)?;
    if !res.status().is_success() {
        return Err(INVALID);
    }
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| INVALID)? {
        if data.len() + chunk.len() > 8 * 1024 * 1024 {
            return Err(INVALID);
        }
        data.extend_from_slice(&chunk);
    }
    let releases: Vec<Release> = serde_json::from_slice(&data).map_err(|_| INVALID)?;
    Ok(select(&releases, current, beta, package()))
}

#[tauri::command]
pub async fn check_update(
    app: tauri::AppHandle,
    net: tauri::State<'_, Network>,
    beta: bool,
) -> Result<Option<Offer>, Failure> {
    latest(&net, &app.package_info().version, beta).await
}

#[cfg(desktop)]
#[tauri::command]
pub async fn install_update(
    app: tauri::AppHandle,
    net: tauri::State<'_, Network>,
    beta: bool,
    version: String,
) -> Result<(), Failure> {
    use tauri_plugin_updater::UpdaterExt;
    let target = package().ok_or(INVALID)?;
    let offer = latest(&net, &app.package_info().version, beta)
        .await?
        .ok_or(INVALID)?;
    if !offer.installable || offer.version != version {
        return Err(INVALID);
    }
    let base =
        format!("https://github.com/tergride/rocketchat-client/releases/download/v{version}");
    let manifest = format!("{base}/updater.json")
        .parse()
        .map_err(|_| INVALID)?;
    let updater = app
        .updater_builder()
        .endpoints(vec![manifest])
        .map_err(|_| INVALID)?
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| INVALID)?;
    let update = updater.check().await.map_err(|_| INVALID)?.ok_or(INVALID)?;
    if update.version != version
        || update.download_url.as_str() != format!("{base}/RocketChat-Client-{version}-{target}")
    {
        return Err(INVALID);
    }
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|_| INVALID)?;
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn release(tag: &str) -> Release {
        Release {
            tag_name: tag.to_string(),
            draft: false,
            prerelease: tag.contains('-'),
            assets: vec![],
        }
    }
    fn pick(list: &[Release], current: &str, beta: bool) -> Option<String> {
        select(list, &Version::parse(current).unwrap(), beta, None).map(|o| o.version)
    }
    #[test]
    fn channels_compare_beta_numbers_and_promote_without_rollback() {
        let mut list = vec![
            release("v1.1.0-beta.10"),
            release("v1.1.0-beta.2"),
            release("v1.0.0"),
        ];
        assert_eq!(
            pick(&list, "1.1.0-beta.1", true).as_deref(),
            Some("1.1.0-beta.10")
        );
        assert_eq!(pick(&list, "1.1.0-beta.2", false), None);
        assert_eq!(pick(&list, "1.0.0", false), None);
        list.push(release("v1.1.0"));
        for beta in [true, false] {
            assert_eq!(pick(&list, "1.1.0-beta.10", beta).as_deref(), Some("1.1.0"));
            assert_eq!(pick(&list, "1.1.0", beta), None);
        }
    }
    #[test]
    fn filters_drafts_wrong_channels_and_unexpected_tags() {
        let mut list = vec![
            release("v4.0.0"),
            release("v3.0.0-beta.1"),
            release("v2.0.0"),
        ];
        list[0].draft = true;
        list[1].prerelease = false;
        list[2].prerelease = true;
        list.extend(
            [
                "v2.0.0-rc.1",
                "v2.0.0-beta.0",
                "v2.0.0-beta.1.1",
                "v2.0.0+build",
                "2.0.0",
            ]
            .map(release),
        );
        assert_eq!(pick(&list, "1.0.0", true), None);
    }
    #[test]
    fn only_a_matching_package_and_manifest_allow_installation() {
        let mut list = [release("v1.2.0")];
        let current = Version::new(1, 0, 0);
        let can =
            |list: &[Release], target| select(list, &current, false, target).unwrap().installable;
        list[0].assets.push(Asset {
            name: "RocketChat-Client-1.2.0-linux-x64.deb".into(),
        });
        assert!(!can(&list, Some("linux-x64.deb")));
        list[0].assets.push(Asset {
            name: "updater.json".into(),
        });
        assert!(can(&list, Some("linux-x64.deb")));
        assert!(!can(&list, Some("windows-x64.exe")));
        assert!(!can(&list, None));
    }
}
