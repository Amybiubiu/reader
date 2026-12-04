Pod::Spec.new do |s|
  s.name = 'ReedProfileMaterial'
  s.version = '1.0.0'
  s.summary = 'UIKit backdrop material for Reed profile covers'
  s.description = s.summary
  s.license = { :type => 'MIT' }
  s.author = 'Reed'
  s.homepage = 'https://reeddaily.com'
  s.platforms = { :ios => '15.1' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.resource_bundles = { 'ReedKubaiIcons' => ['Resources/Kubai/*.png', 'Resources/Kubai/LICENSE'] }
end
