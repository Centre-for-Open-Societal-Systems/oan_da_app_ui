pipeline {
    agent any

    options {
        disableConcurrentBuilds()
        timeout(time: 105, unit: 'MINUTES')
    }

    environment {
        AWS_REGION      = 'ap-south-1'
        AWS_ACCOUNT_ID  = '379220350808'
        IMAGE_REGISTRY  = '379220350808.dkr.ecr.ap-south-1.amazonaws.com'
        // develop is installed on the services-development (oan_dev) k3s node, i-09ad0ea954f499105
        // (stage "develop → oan_dev (helm)"), from the image pushed here with the tag <package.json version>-develop.<build>.
        // The old DA node (65.0.132.192) is no longer used by this pipeline.
        ECR_REPO        = 'eoan/oan-da-app-ui/da-app-ui'
        // oan_dev's private address: APISIX binds its ports 80/443, the oan_dev verify calls it from the VPN agent.
        OAN_DEV_EDGE_IP = '10.0.1.131'
        // Default backend baked into the image. The Helm values set API_BASE_URL per environment at runtime
        // (helm/environments/<env>/oan-da-app-ui.yaml), which overrides this.
        API_BASE_URL    = 'https://da-services.development.oanstaging.com'
        // staging builds nothing: it promotes what develop built from the same source tree to the QA cluster
        // (13.127.77.101, https://da-app.qa.oanstaging.com), as oan_grievance_ui.
        QA_VERIFY_URL   = 'https://da-app.qa.oanstaging.com/login'
    }

    stages {

        stage('Checkout') {
            steps {
                checkout scm
                script {
                    // The Helm chart version, also the image tag in eoan/oan-da-app-ui/da-app-ui (ci/package_chart.py version):
                    //   develop <package.json version>-develop.<build>, built and pushed by "Build image" / "Push image";
                    //   staging <package.json version>-staging.<build>: the develop image of the same source tree, tagged
                    //   again by "Package chart" (promote). Nothing is rebuilt for the QA cluster.
                    // Other branches (PRs) run checkout + install/test only.
                    env.HELM_IMAGE = ''
                    if (env.BRANCH_NAME == 'develop' || env.BRANCH_NAME == 'staging') {
                        env.IMMUTABLE_TAG = sh(returnStdout: true, script: 'python3 ci/package_chart.py version').trim()
                    }
                    if (env.BRANCH_NAME == 'develop') {
                        env.HELM_IMAGE = "${env.IMAGE_REGISTRY}/${env.ECR_REPO}:${env.IMMUTABLE_TAG}"
                    }
                    echo "Branch ${env.BRANCH_NAME} -> image ${env.HELM_IMAGE ?: '(none)'}"
                }
            }
        }

        stage('Install & test') {
            steps {
                // npm project (package-lock.json); `npm run check` = lint + typecheck + vitest.
                // `next typegen` first: PageProps / LayoutProps are generated global types (Next 15.5+),
                // and a clean checkout does not have them, so `tsc --noEmit` fails without it.
                sh '''
                    docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e CI=true \
                        -v "$PWD":/app -w /app node:24-alpine \
                        sh -c "npm ci && npx next typegen && npm run check"
                '''
            }
        }

        // Built with Docker on this Jenkins build agent.
        stage('Build image') {
            when { branch 'develop' }
            steps {
                // API_BASE_URL is the image's default for the /v1 proxy (see Dockerfile); Helm overrides it per env.
                sh '''
                    docker build --pull \
                        --build-arg API_BASE_URL="$API_BASE_URL" \
                        -t "$HELM_IMAGE" \
                        .
                '''
            }
        }

        // services-development pulls from ECR with its own IAM role, so the agent's copy is removed after the push.
        stage('Push image') {
            when { branch 'develop' }
            steps {
                withCredentials([[
                    $class: 'AmazonWebServicesCredentialsBinding',
                    credentialsId: 'aws-ecr-creds'
                ]]) {
                    sh '''#!/usr/bin/env bash
                        set -euo pipefail
                        # ECR does not create a repository on push.
                        aws ecr describe-repositories --region "$AWS_REGION" --repository-names "$ECR_REPO" >/dev/null 2>&1 \
                            || aws ecr create-repository --region "$AWS_REGION" --repository-name "$ECR_REPO" >/dev/null

                        aws ecr get-login-password --region "$AWS_REGION" \
                            | docker login --username AWS --password-stdin "$IMAGE_REGISTRY"
                        trap 'docker logout "$IMAGE_REGISTRY" > /dev/null; docker rmi "$HELM_IMAGE" > /dev/null 2>&1 || true' EXIT
                        docker push "$HELM_IMAGE"
                        echo "Pushed $HELM_IMAGE"
                    '''
                }
            }
        }

        // Flow (develop): Build image -> Push image -> Package chart -> deploy (services-development) -> Publish chart.
        // helm/oan-da-app-ui is zipped with this build's image before the deploy; the deploy installs
        // that archive, and the same archive is published to oan-helm afterwards.
        // staging: `promote` instead of `package` (as oan_a2c and oan_da_app_services): the chart develop built from this
        // source tree, its image tagged <package.json version>-staging.<build> in ECR. Fails if develop never built this
        // tree: merge develop into staging.
        stage('Package chart') {
            when { anyOf { branch 'develop'; branch 'staging' } }
            steps {
                script {
                    env.IMAGE_TAG = env.IMMUTABLE_TAG
                    env.SOURCE_COMMIT = sh(returnStdout: true, script: 'git rev-parse --verify HEAD').trim()
                    env.COMMIT_SUBJECT = sh(returnStdout: true, script: 'git log -1 --pretty=%s').trim()
                    env.IMAGE_REPOSITORY = "${env.IMAGE_REGISTRY}/${env.ECR_REPO}"
                    if (env.BRANCH_NAME == 'staging') {
                        // The workspace holds the staging branch only; promote needs the develop commits the chart index names.
                        withCredentials([gitUsernamePassword(credentialsId: scm.userRemoteConfigs[0].credentialsId, gitToolName: 'Default')]) {
                            sh 'git fetch --quiet --no-tags origin +refs/heads/develop:refs/remotes/origin/develop'
                        }
                    }
                }
                // promote tags the image in ECR (batch-get-image + put-image) with the same credential as "Push image".
                withCredentials([[
                    $class: 'AmazonWebServicesCredentialsBinding',
                    credentialsId: 'aws-ecr-creds'
                ]]) {
                    sh "python3 ci/package_chart.py ${env.BRANCH_NAME == 'staging' ? 'promote' : 'package'}"
                }
                // The deploy stage runs on the VPN deploy agent, which gets the archive from here.
                stash name: 'built-chart', includes: 'built-chart/**'
            }
        }

        stage('develop → oan_dev (helm)') {
            when { beforeAgent true; branch 'develop' }
            agent { label 'oan-ci-deploy' }   // VPN agent with helm and kubectl that reaches the oan_dev API
            options { timeout(time: 20, unit: 'MINUTES') }
            steps {
                checkout scm
                unstash 'built-chart'
                withCredentials([file(credentialsId: 'oan-dev-kubeconfig', variable: 'KUBECONFIG')]) {
                    sh 'bash ci/deploy-helm-dev.sh'
                }
            }
        }

        // Through APISIX on oan_dev by its private address: public DNS may still point elsewhere.
        stage('Verify (oan_dev)') {
            when { beforeAgent true; branch 'develop' }
            agent { label 'oan-ci-deploy' }
            steps {
                sh '''
                    host=da-app.development.oanstaging.com
                    url="https://$host/login"
                    for i in $(seq 1 10); do
                        code=$(curl -sL -o /dev/null -w "%{http_code}" --resolve "$host:443:$OAN_DEV_EDGE_IP" "$url" || true)
                        echo "attempt $i: $url -> $code"
                        [ "$code" = "200" ] && exit 0
                        sleep 6
                    done
                    echo "da-app-ui did not return 200 at $url"
                    exit 1
                '''
            }
        }

        // ---- staging -> Helm release `da-app-ui` on the QA cluster (qa.oanstaging.com), as oan_grievance_ui ----
        // The only staging deploy. Installs the promoted
        // archive with helm/environments/staging; the kubeconfig is the jenkins-qa-deployer ServiceAccount
        // (oan-helm docs/qa-cluster.md), whose oan-cluster-access lists namespace da-app.
        stage('staging → QA cluster (helm)') {
            when { beforeAgent true; branch 'staging' }
            agent { label 'oan-ci-deploy' }   // VPN agent with helm and kubectl; must reach the QA API
            options { timeout(time: 20, unit: 'MINUTES') }
            steps {
                checkout scm
                unstash 'built-chart'
                withCredentials([file(credentialsId: 'oan-qa-kubeconfig', variable: 'KUBECONFIG')]) {
                    sh 'DEPLOY_ENV=staging bash ci/deploy-helm-dev.sh'
                }
            }
        }

        // Through APISIX on the QA node by public DNS (*.qa.oanstaging.com -> 13.127.77.101), as oan_grievance_ui.
        stage('Verify (QA)') {
            when { beforeAgent true; branch 'staging' }
            agent { label 'oan-ci-deploy' }
            steps {
                sh '''
                    for i in $(seq 1 10); do
                        code=$(curl -sL -o /dev/null -w "%{http_code}" -m 10 "$QA_VERIFY_URL" || true)
                        echo "attempt $i: $QA_VERIFY_URL -> $code"
                        [ "$code" = "200" ] && exit 0
                        sleep 6
                    done
                    echo "da-app-ui did not return 200 at $QA_VERIFY_URL"
                    exit 1
                '''
            }
        }

        // Adds the archive built by 'Package chart' to repository/<branch>/ of oan-helm (develop or staging), only
        // after the oan_dev / QA deploy succeeded.
        stage('Publish chart') {
            when { anyOf { branch 'develop'; branch 'staging' } }
            steps {
                // UNSTABLE, not failed: the image is already deployed.
                catchError(buildResult: 'UNSTABLE', stageResult: 'UNSTABLE') {
                    withCredentials([usernamePassword(credentialsId: 'oan-helm-fork-token', usernameVariable: 'GH_USER', passwordVariable: 'GH_TOKEN')]) {
                        sh 'python3 ci/package_chart.py publish'
                    }
                }
            }
        }

        // ---- main -> release candidate N.N.N-rc.<build>, then the UAT (ATI oan-cluster) pull request in oan-helm ----
        // Nothing is rebuilt: the staging chart of this same source tree and its image get the -rc version, and the chart is
        // published to repository/main/ of oan-helm. release-uat then opens the pull request that moves the UAT pin to it, and
        // the last stage installs it on UAT from the branch of that pull request, with helm/environments/uat of the released
        // commit. Merge the pull request once the build is green, so oan-helm records what UAT runs.
        stage('main → release candidate chart') {
            when { branch 'main' }
            steps {
                script {
                    env.IMMUTABLE_TAG = sh(returnStdout: true, script: 'python3 ci/package_chart.py version').trim()
                    env.IMAGE_TAG = env.IMMUTABLE_TAG
                    env.SOURCE_COMMIT = sh(returnStdout: true, script: 'git rev-parse --verify HEAD').trim()
                    env.COMMIT_SUBJECT = sh(returnStdout: true, script: 'git log -1 --pretty=%s').trim()
                    env.IMAGE_REPOSITORY = "${env.IMAGE_REGISTRY}/${env.ECR_REPO}"
                    // The workspace holds main only; promote needs the staging and develop commits the chart index names.
                    withCredentials([gitUsernamePassword(credentialsId: scm.userRemoteConfigs[0].credentialsId, gitToolName: 'Default')]) {
                        sh 'git fetch --quiet --no-tags origin +refs/heads/staging:refs/remotes/origin/staging +refs/heads/develop:refs/remotes/origin/develop'
                    }
                }
                withCredentials([[
                    $class: 'AmazonWebServicesCredentialsBinding',
                    credentialsId: 'aws-ecr-creds'
                ]]) {
                    sh 'python3 ci/package_chart.py promote'
                }
                withCredentials([usernamePassword(credentialsId: 'oan-helm-fork-token', usernameVariable: 'GH_USER', passwordVariable: 'GH_TOKEN')]) {
                    sh 'python3 ci/package_chart.py publish'
                }
            }
        }

        stage('main → UAT release PR (oan-helm)') {
            when { branch 'main' }
            steps {
                withCredentials([usernamePassword(credentialsId: 'oan-helm-fork-token', usernameVariable: 'GH_USER', passwordVariable: 'GH_TOKEN')]) {
                    sh 'python3 ci/package_chart.py release-uat'
                }
            }
        }

        // Nothing reaches UAT unless every GitHub check of this commit passed, as in oan_farmer_app_service. It waits up to 30
        // minutes for running ones, here and not in the next stage, which holds the only executor of its label.
        stage('main → checks green') {
            when { branch 'main' }
            steps {
                withCredentials([usernamePassword(credentialsId: 'oan-helm-fork-token', usernameVariable: 'GH_USER', passwordVariable: 'GH_TOKEN')]) {
                    sh '''#!/usr/bin/env bash
                        set -euo pipefail
                        check=$(mktemp)
                        trap 'rm -f "$check"' EXIT
                        curl -fsSL --retry 3 -o "$check" \
                            https://raw.githubusercontent.com/Centre-for-Open-Societal-Systems/oan-helm/main/scripts/ci/require_green_checks.sh
                        bash "$check" Centre-for-Open-Societal-Systems/oan_da_app_ui HEAD
                    '''
                }
            }
        }

        // Every merge to main is installed on UAT, from the branch the release pull request was opened with: only the UI,
        // never the releases of the API, which have their own repository and release. The script stops before any change when the cluster is
        // not oan-cluster, the version cannot be told to be newer than what UAT runs (the first -rc after a -staging version of
        // the same N.N.N is installed by hand), or the dry run fails.
        // After a failed install, fix the cause and start a build of main by hand (only that may upgrade a failed release).
        stage('main → UAT oan-cluster (helm)') {
            when { beforeAgent true; branch 'main' }
            // The registries' prod deploys run here: ATI allows only the Jenkins controller's address. It has one executor,
            // shared with them, and neither helm nor kubectl: both run from the images those deploys use. Never build here.
            agent { label 'ati-prod-deploy' }
            options { timeout(time: 60, unit: 'MINUTES') }
            steps {
                script {
                    env.RETRY_FAILED = currentBuild.getBuildCauses('hudson.model.Cause$UserIdCause').isEmpty() ? '0' : '1'
                }
                withCredentials([file(credentialsId: 'uat-da-app-deployer-kubeconfig', variable: 'KUBECONFIG')]) {
                    sh '''#!/usr/bin/env bash
                        set -euo pipefail
                        release="uat/oan-da-app-ui-$IMMUTABLE_TAG"
                        rm -rf oan-helm-uat uat-tools
                        trap 'rm -rf "$WORKSPACE/oan-helm-uat" "$WORKSPACE/uat-tools"' EXIT
                        git clone --quiet --depth 1 --filter=blob:none --sparse --no-checkout --branch "$release" \
                            https://github.com/Centre-for-Open-Societal-Systems/oan-helm.git oan-helm-uat
                        cd oan-helm-uat
                        git sparse-checkout set scripts/ci environments/ati
                        git checkout --quiet "$release"

                        # Commands on PATH, not functions: oan-helm's scripts start shells of their own. Temporary files
                        # go under the workspace, the only folder the containers see.
                        mkdir -p "$WORKSPACE/uat-tools/tmp"
                        tool() {
                            {
                                echo '#!/bin/sh'
                                echo 'exec docker run --rm -i --network host -u "$(id -u):$(id -g)" -e HOME=/tmp -e KUBECONFIG=/kubeconfig -v "$KUBECONFIG:/kubeconfig:ro" -v "$WORKSPACE:$WORKSPACE" -w "$PWD" '"$2"' "$@"'
                            } > "$WORKSPACE/uat-tools/$1"
                            chmod +x "$WORKSPACE/uat-tools/$1"
                        }
                        tool helm alpine/helm:3.19.0
                        tool kubectl registry.k8s.io/kubectl:v1.31.4
                        export PATH="$WORKSPACE/uat-tools:$PATH" TMPDIR="$WORKSPACE/uat-tools/tmp"

                        bash scripts/ci/deliver_uat_app.sh da-app da-app-ui
                    '''
                }
            }
        }
    }

    post {
        failure {
            script {
                if (env.BRANCH_NAME == 'staging') {
                    echo "da-app-ui staging (QA cluster) deploy failed. Check the stage logs above; 'helm history da-app-ui -n da-app' on QA shows whether Helm rolled back."
                } else {
                    echo "da-app-ui ${env.BRANCH_NAME} build failed. Check the stage logs above; 'helm history da-app-ui -n da-app' on services-development (oan_dev) shows the release state."
                }
            }
        }
    }
}
